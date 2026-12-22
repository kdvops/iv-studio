"""IV Studio cloud gate: the only way in to a cloud ComfyUI.

A public cloud address would otherwise give anyone who found it a free GPU and every file on it, so
this sits in front of ComfyUI (127.0.0.1:8188) on port 8189 and lets a request through only with the
token IV Studio created: an `Authorization: Bearer <token>` header, or `?iv_token=` for the few
requests that can't carry headers. HTTP (with Range, so videos seek) and ComfyUI's websocket are both
proxied. While ComfyUI is still starting, requests get 503 so IV Studio can show "warming up".

On RunPod (IV_PLATFORM=runpod, see runpod_boot.py) the gate does more, because a RunPod pod neither stops
by itself nor has a volume IV Studio can write to directly:
  /iv/health   also reports the boot stage (installing, downloading models, ready) from /tmp/iv-status.json,
               and how far a model download (/iv/fetch) has got
  /iv/upload   takes a LoRA or RefMod in chunks (RunPod's proxy refuses bodies over 100 MB)
               into /workspace/models, checked against its SHA-256 before it is kept; a full volume answers
               507 with plain words (and the half-written file removed), not a bare 500 (#110)
  /iv/files    lists the model files on the volume ({path: size})
  /iv/fetch    POST {"ids": [...], "hf": "<Hugging Face token or empty>"}: downloads those models (models.json
               and cloud.json ids, ivcloud.py) onto the volume in the background, each checked against its SHA-256

On both platforms /iv/voice... runs IV Studio's voice engine beside ComfyUI (voicehost.py); a ComfyUI prompt
stops it first, so a render gets the whole GPU.
  idle         with nothing to do for IV_IDLE_SECONDS the pod deletes itself, so the GPU stops billing;
               ComfyUI, the models and every render stay on the network volume
"""
import asyncio
import hashlib
import hmac
import json
import os
import subprocess
import time
import urllib.request
from pathlib import Path

import threading

import aiohttp
from aiohttp import WSMsgType, web

try:  # beside this file on RunPod (runpod_boot.py puts it on PYTHONPATH); Modal's gate doesn't need it
    import ivcloud
except ImportError:  # pragma: no cover
    ivcloud = None
try:  # the voice engine's host, beside this file on both platforms
    import voicehost
except ImportError:  # pragma: no cover - an older bundle without it
    voicehost = None

TOKEN = os.environ["IV_TOKEN"]
UPSTREAM = os.environ.get("IV_UPSTREAM", "http://127.0.0.1:8188")  # settable for tests
HOP = {"connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailers", "transfer-encoding", "upgrade", "host", "content-length", "content-encoding"}
RUNPOD = os.environ.get("IV_PLATFORM") == "runpod"
STATUS = Path(os.environ.get("IV_STATUS_FILE", "/tmp/iv-status.json"))
MODELS = Path(os.environ.get("IV_MODELS_DIR", "/workspace/models"))
UPLOAD_FOLDERS = ("loras/", "refmods/")
IDLE = int(os.environ.get("IV_IDLE_SECONDS", "300"))
SETUP_LIMIT = int(os.environ.get("IV_SETUP_LIMIT", str(3 * 3600)))  # a stuck install still ends
last_seen = time.time()
started = time.time()
HERE = Path(os.environ.get("IV_MANIFEST_DIR") or Path(__file__).parent)  # models.json and cloud.json (settable for tests)
fetching = {}  # the model download /iv/fetch started: {state: running|done|error, ids, current, error}


def allowed(req):
    bearer = req.headers.get("Authorization", "")
    given = bearer[7:] if bearer.startswith("Bearer ") else req.query.get("iv_token", "")
    return hmac.compare_digest(given.encode(), TOKEN.encode())


def upstream_url(req):
    query = [(k, v) for k, v in req.query.items() if k != "iv_token"]
    return UPSTREAM + req.path, query


def stage():
    try:
        return json.loads(STATUS.read_text())
    except (OSError, ValueError):
        return {}


async def proxy_ws(req, session):
    url, query = upstream_url(req)
    client = web.WebSocketResponse(max_msg_size=0)
    await client.prepare(req)
    async with session.ws_connect(url.replace("http", "ws", 1), params=query, max_msg_size=0) as upstream:

        async def pump(src, dst):
            async for msg in src:
                if msg.type == WSMsgType.TEXT:
                    await dst.send_str(msg.data)
                elif msg.type == WSMsgType.BINARY:
                    await dst.send_bytes(msg.data)
                else:
                    break

        await asyncio.wait([asyncio.create_task(pump(client, upstream)), asyncio.create_task(pump(upstream, client))], return_when=asyncio.FIRST_COMPLETED)
    return client


def upload_target(rel):
    """The file a model upload writes, or None when the path leaves the allowed model folders."""
    rel = rel.replace("\\", "/").lstrip("/")
    if not rel.startswith(UPLOAD_FOLDERS) or ".." in rel.split("/") or not rel.endswith(".safetensors"):
        return None
    return MODELS / rel


def disk_full(e):
    return bool(ivcloud and ivcloud.disk_full(e))


def full_response(part=None, need=None):
    """507 with plain words for a full models volume (#110): the half-written .part is removed first, so the next
    try starts clean. free/total are what the filesystem reports (a network volume's quota can be lower)."""
    if part is not None:
        try:
            part.unlink(missing_ok=True)
        except OSError:
            pass
    free, total = ivcloud.disk_space(MODELS) if ivcloud else (None, None)
    gb = lambda b: round(b / 1e9, 1) if b is not None else None  # noqa: E731
    words = ivcloud.disk_words() if ivcloud else "Your cloud storage is full."
    return web.json_response({"error": words, "disk": "full", "freeGb": gb(free), "totalGb": gb(total), "needGb": gb(need)}, status=507)


async def upload(req):
    """PUT ?path=&offset= writes one chunk; POST ?path=&sha256= checks the whole file and keeps it. The first chunk
    may carry &size= (the whole file): when the volume clearly has no room for it, the upload stops there with 507."""
    dest = upload_target(req.query.get("path", ""))
    if dest is None:
        return web.json_response({"error": "uploads go into loras/ or refmods/ as .safetensors"}, status=400)
    part = dest.with_name(dest.name + ".part")
    if req.method == "PUT":
        offset = int(req.query.get("offset", "0"))
        try:
            size = int(req.query.get("size", "0") or 0)
        except ValueError:
            size = 0
        if offset == 0 and size and ivcloud:
            free, _total = ivcloud.disk_space(MODELS)
            if free is not None and free < size + (16 << 20):
                return full_response(need=size)
        try:
            part.parent.mkdir(parents=True, exist_ok=True)
            if offset == 0:
                part.write_bytes(b"")
            elif not part.exists() or part.stat().st_size != offset:
                return web.json_response({"error": "chunk out of order", "have": part.stat().st_size if part.exists() else 0}, status=409)
            with open(part, "ab") as f:
                async for chunk in req.content.iter_chunked(1 << 20):
                    f.write(chunk)
                f.flush()
                os.fsync(f.fileno())
        except OSError as e:
            if disk_full(e):
                return full_response(part)
            raise
        return web.json_response({"have": part.stat().st_size})
    if not part.exists():
        return web.json_response({"error": "nothing was uploaded to that path"}, status=404)
    want = req.query.get("sha256", "").lower()
    h = hashlib.sha256()
    with open(part, "rb") as f:
        while chunk := f.read(1 << 22):
            h.update(chunk)
    if want and h.hexdigest() != want:
        part.unlink()
        return web.json_response({"error": "the upload did not match its checksum; it was removed"}, status=422)
    part.replace(dest)
    return web.json_response({"saved": dest.relative_to(MODELS).as_posix(), "sha256": h.hexdigest()})


def run_fetch(models, token):
    """In a thread: the models onto the volume, reporting through `fetching` (and /iv/health)."""
    global last_seen
    try:
        def say(e):
            global last_seen
            last_seen = time.time()  # a download keeps the pod up
            fetching.update(current={k: e.get(k) for k in ("id", "label", "state", "percent", "got", "total", "index", "count", "speed", "resumed")})

        done = ivcloud.fetch(models, MODELS, token=token, progress=say)
        fetching.update(state="done", done=done)
    except Exception as e:  # noqa: BLE001 - the reason goes back to IV Studio in words
        fetching.update(state="error", error=ivcloud.disk_words() if disk_full(e) else str(e)[:600])
    last_seen = time.time()


async def fetch(req):
    """POST {"ids": [...], "hf": token}: starts the download (one at a time). GET: how it's going."""
    if req.method == "GET":
        return web.json_response(fetching or {"state": "idle"})
    if fetching.get("state") == "running":
        return web.json_response({"error": "a download is already running", **fetching}, status=409)
    body = await req.json()
    cloud, manifest = ivcloud.load(HERE)
    every = ivcloud.catalog(cloud, manifest)
    ids = [i for i in body.get("ids", []) if isinstance(i, str)]
    unknown = [i for i in ids if i not in every]
    if unknown or not ids:
        return web.json_response({"error": f"unknown models: {', '.join(unknown) or '(none asked for)'}"}, status=400)
    fetching.clear()
    fetching.update(state="running", ids=ids, at=int(time.time()))
    threading.Thread(target=run_fetch, args=([every[i] for i in ids], body.get("hf") or os.environ.get("HF_TOKEN") or None), daemon=True).start()
    return web.json_response(fetching)


async def handle(req):
    global last_seen
    if req.path == "/iv/health":  # says only that the gate is up, and on RunPod how far the boot got; no token needed
        return web.json_response({"gate": "ok", **({"platform": "runpod", **stage(), **({"fetch": fetching} if fetching else {})} if RUNPOD else {})})
    if not allowed(req):
        return web.Response(status=401, text="IV Studio token required")
    # IV Studio refreshing its saved model lists (X-IV-Peek) isn't use: it never keeps an idle GPU up (#111)
    if not req.headers.get("X-IV-Peek"):
        last_seen = time.time()
    if RUNPOD and req.path == "/iv/upload":
        return await upload(req)
    if req.path.startswith("/iv/voice"):
        if not voicehost:
            return web.json_response({"error": "this cloud setup has no voice engine; set it up again"}, status=404)
        return await req.app["voice"].handle(req)
    # a render gets the whole GPU: the voice engine stops first (it starts again on the next line)
    if req.path == "/prompt" and req.method == "POST" and req.app.get("voice"):
        req.app["voice"].stop()
    if RUNPOD and req.path == "/iv/files":
        return web.json_response(await asyncio.to_thread(ivcloud.listing, MODELS))
    if RUNPOD and req.path == "/iv/fetch":
        return await fetch(req)
    session = req.app["session"]
    try:
        if req.headers.get("Upgrade", "").lower() == "websocket":
            return await proxy_ws(req, session)
        url, query = upstream_url(req)
        headers = {k: v for k, v in req.headers.items() if k.lower() not in HOP | {"authorization", "origin", "referer", "sec-fetch-site", "sec-fetch-mode", "sec-fetch-dest"}}
        body = await req.read() if req.can_read_body else None
        async with session.request(req.method, url, params=query, headers=headers, data=body, allow_redirects=False) as up:
            resp = web.StreamResponse(status=up.status, headers={k: v for k, v in up.headers.items() if k.lower() not in HOP})
            await resp.prepare(req)
            async for chunk in up.content.iter_chunked(1 << 16):
                await resp.write(chunk)
            await resp.write_eof()
            return resp
    except aiohttp.ClientConnectorError:
        return web.Response(status=503, text="ComfyUI is starting")


def delete_self():
    """Deletes this pod with the pod's own RunPod key. Tries runpodctl, then the REST API, then GraphQL."""
    pod, key = os.environ.get("RUNPOD_POD_ID"), os.environ.get("RUNPOD_API_KEY")
    if not pod:
        return False
    print(f"[iv] idle: deleting pod {pod} so the GPU stops billing", flush=True)
    try:
        if subprocess.run(["runpodctl", "remove", "pod", pod], timeout=60).returncode == 0:
            return True
    except (OSError, subprocess.SubprocessError):
        pass
    if not key:
        return False
    attempts = [
        urllib.request.Request(f"https://api.runpod.io/v2/pods/{pod}", method="DELETE", headers={"Authorization": f"Bearer {key}"}),
        urllib.request.Request(
            f"https://api.runpod.io/graphql?api_key={key}",
            data=json.dumps({"query": f'mutation {{ podTerminate(input: {{podId: "{pod}"}}) }}'}).encode(),
            headers={"Content-Type": "application/json"},
        ),
    ]
    for r in attempts:
        try:
            with urllib.request.urlopen(r, timeout=60) as res:
                if res.status < 300:
                    return True
        except Exception as e:  # noqa: BLE001 - any failure moves on to the next way
            print(f"[iv] could not delete the pod that way: {e}", flush=True)
    return False


async def idle_watch(app):
    """RunPod only: the pod deletes itself once nothing has asked for anything for IV_IDLE_SECONDS and
    ComfyUI's queue is empty. Setup (installing, downloading models) counts as busy, up to IV_SETUP_LIMIT."""
    session = app["session"]
    while True:
        await asyncio.sleep(30)
        st = stage().get("stage")
        if st not in ("ready", "error"):
            if time.time() - started > SETUP_LIMIT:
                delete_self()
            continue
        voice = app.get("voice")
        voice_busy = voice and (voice.pending or voice.setup.get("state") == "running")
        if time.time() - last_seen < IDLE or fetching.get("state") == "running" or voice_busy:
            continue
        try:
            async with session.get(UPSTREAM + "/queue") as r:
                q = await r.json()
            if q.get("queue_running") or q.get("queue_pending"):
                continue
        except Exception:  # noqa: BLE001 - ComfyUI down: nothing can be running
            pass
        if delete_self():
            return


async def free_comfy(app):
    """Before the voice engine loads: ComfyUI unloads its models, when nothing is queued there."""
    session = app["session"]
    async with session.get(UPSTREAM + "/queue") as r:
        q = await r.json()
    if not q.get("queue_running") and not q.get("queue_pending"):
        async with session.post(UPSTREAM + "/free", json={"unload_models": True, "free_memory": True}) as r:
            await r.read()


async def start_session(app):
    app["session"] = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=None, sock_connect=5), auto_decompress=False)
    if voicehost:
        app["voice"] = voicehost.VoiceHost(free=lambda: free_comfy(app))
        app["voice_idle"] = asyncio.create_task(app["voice"].idle_watch())
    if RUNPOD:
        app["idle"] = asyncio.create_task(idle_watch(app))


async def close_session(app):
    if app.get("voice"):
        app["voice"].stop()
    await app["session"].close()


def main():
    app = web.Application(client_max_size=4 * 1024**3)
    app.router.add_route("*", "/{tail:.*}", handle)
    app.on_startup.append(start_session)
    app.on_cleanup.append(close_session)
    web.run_app(app, host="0.0.0.0", port=int(os.environ.get("IV_GATE_PORT", "8189")), access_log=None)


if __name__ == "__main__":
    main()
