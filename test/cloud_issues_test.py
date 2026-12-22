"""The pods' side of GitHub #110 and #111, without a cloud: run by test/cloud-issues.mjs as
    python test/cloud_issues_test.py
A full disk (ENOSPC 28, EDQUOT 122) during an upload to gate.py (render pod) or runpod_train.py (training pod) is a
507 with plain words and no .part left behind; the gate's first chunk says the size and a volume with no room for it
stops there; reading with X-IV-Peek doesn't count as use (#111); the boot script's error names the disk.
gate.py's part needs aiohttp; without it that part is skipped (and says so)."""
import errno
import json
import os
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CLOUD = ROOT / "resources" / "cloud"
sys.path.insert(0, str(CLOUD))
TMP = Path(tempfile.mkdtemp(prefix="iv-cloud-issues-"))
os.environ.update(IV_TOKEN="tok", IV_PLATFORM="runpod", IV_MODELS_DIR=str(TMP / "models"), IV_STATUS_FILE=str(TMP / "status.json"), IV_MANIFEST_DIR=str(CLOUD), IV_WORKSPACE=str(TMP / "ws"), IV_RUN="nina_1", IV_MODE="serve")
import ivcloud  # noqa: E402

passed = failed = 0


def ok(cond, what):
    global passed, failed
    if cond:
        passed += 1
        print(f"  ok   {what}")
    else:
        failed += 1
        print(f"  FAIL {what}")


def no_long_dash(s):
    return "—" not in s and "–" not in s


class FullFile:
    """A file whose disk fills on the first write."""

    def __init__(self, code):
        self.code = code

    def write(self, b):
        raise OSError(self.code, os.strerror(self.code) if self.code != 122 else "Disk quota exceeded")

    def flush(self):
        pass

    def fileno(self):
        return 0

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def full_open(code):
    real = open

    def fake(file, mode="r", *a, **k):
        if str(file).endswith(".part") and "a" in mode:
            return FullFile(code)
        return real(file, mode, *a, **k)

    return fake


# ---------- ivcloud: what a full disk looks like ----------
print("ivcloud.disk_full / disk_words")
ok(ivcloud.disk_full(OSError(errno.ENOSPC, "No space left on device")), "ENOSPC (28) is a full disk")
ok(ivcloud.disk_full(OSError(122, "Disk quota exceeded")), "EDQUOT (122, RunPod's volume quota) is a full disk")
ok(ivcloud.disk_full(RuntimeError("cp: error writing 'x': Disk quota exceeded")), "the words alone (a failed command's message) count too")
ok(not ivcloud.disk_full(OSError(errno.EACCES, "Permission denied")) and not ivcloud.disk_full(ValueError("bad")), "other errors don't")
w = ivcloud.disk_words()
ok("full" in w and "bigger" in w and no_long_dash(w), f"plain words, no long dash: {w}")
free, total = ivcloud.disk_space(TMP / "models" / "not-yet")
ok(free is not None and total and free <= total, "disk_space of a folder not made yet asks its nearest parent")

# ---------- runpod_boot.py: a boot that fails on a full disk says so ----------
print("runpod_boot.py")
src = (CLOUD / "runpod_boot.py").read_text(encoding="utf-8")
ok("ivcloud.disk_words() if full" in src and "ivcloud.disk_full(e)" in src, "the boot's error status uses the disk words for a full disk")

# ---------- runpod_train.py (the training pod, standard library) ----------
print("runpod_train.py upload on a full volume")
import runpod_train  # noqa: E402

srv = ThreadingHTTPServer(("127.0.0.1", 0), runpod_train.Handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
turl = f"http://127.0.0.1:{srv.server_address[1]}"


def call(url, method="PUT", body=b"x" * 2048, headers=None):
    req = urllib.request.Request(url, data=body if method in ("PUT", "POST") else None, method=method, headers={"Authorization": "Bearer tok", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


for code in (28, 122):
    runpod_train.open = full_open(code)
    try:
        st, body = call(f"{turl}/iv/upload?path=datasets/nina_1/still_01.png&offset=0")
    finally:
        del runpod_train.open
    part = TMP / "ws" / "datasets" / "nina_1" / "still_01.png.part"
    ok(st == 507 and body.get("disk") == "full" and "training volume" in body.get("error", ""), f"errno {code}: 507 naming the training volume")
    ok(not part.exists(), f"errno {code}: the half-written .part is gone")
    ok(no_long_dash(body.get("error", "")), f"errno {code}: no long dash")
st, body = call(f"{turl}/iv/upload?path=datasets/nina_1/still_01.png&offset=0")
ok(st == 200 and body.get("have") == 2048, "with room, the same upload still works")
ok(runpod_train.disk_full(RuntimeError("OSError: [Errno 122] Disk quota exceeded")) and not runpod_train.disk_full(RuntimeError("CUDA out of memory")), "a trainer log line with the quota error counts as a full disk; others don't")
srv.shutdown()

# ---------- gate.py (the render pod; aiohttp) ----------
try:
    import aiohttp  # noqa: F401
    from aiohttp.test_utils import TestClient, TestServer
except ImportError:
    print("  skip gate.py (no aiohttp in this Python)")
    print(f"\n{passed} passed, {failed} failed")
    sys.exit(1 if failed else 0)

import asyncio  # noqa: E402

from aiohttp import web  # noqa: E402

import gate  # noqa: E402

print("gate.py upload on a full volume, the size check, and peeking")


async def gate_tests():
    app = web.Application(client_max_size=64 * 1024**2)
    app.router.add_route("*", "/{tail:.*}", gate.handle)
    async with TestClient(TestServer(app)) as c:
        H = {"Authorization": "Bearer tok"}
        part = TMP / "models" / "loras" / "MiniMax H3" / "nina" / "n.safetensors.part"
        for code in (28, 122):
            gate.open = full_open(code)
            try:
                r = await c.put("/iv/upload", params={"path": "loras/MiniMax H3/nina/n.safetensors", "offset": "0"}, data=b"y" * 4096, headers=H)
                body = await r.json()
            finally:
                del gate.open
            ok(r.status == 507 and body.get("disk") == "full" and "full" in body.get("error", ""), f"errno {code}: 507 with plain words, not a bare 500")
            ok(body.get("totalGb") is not None and body.get("freeGb") is not None, f"errno {code}: says the volume's size and free space where it can see them")
            ok(not part.exists(), f"errno {code}: the half-written .part is removed")
        # the size on the first chunk, against what the volume has free
        real = gate.ivcloud.disk_space
        gate.ivcloud.disk_space = lambda p: (100 * 1024**2, 100 * 1024**3)
        try:
            r = await c.put("/iv/upload", params={"path": "loras/big.safetensors", "offset": "0", "size": str(5 * 1024**3)}, data=b"z", headers=H)
            body = await r.json()
            ok(r.status == 507 and body.get("needGb") == 5.4 and body.get("freeGb") == 0.1, "a 5 GB file on a volume with 100 MB free stops at the first chunk")
            r = await c.put("/iv/upload", params={"path": "loras/small.safetensors", "offset": "0", "size": str(10 * 1024**2)}, data=b"z", headers=H)
            ok(r.status == 200, "a file that fits goes ahead")
        finally:
            gate.ivcloud.disk_space = real
        r = await c.put("/iv/upload", params={"path": "loras/ok.safetensors", "offset": "0", "size": "3"}, data=b"abc", headers=H)
        ok(r.status == 200 and (await r.json()).get("have") == 3, "an ordinary upload is unchanged")
        # #111: a refresh doesn't keep an idle GPU up
        gate.last_seen = 0
        await c.get("/iv/files", headers={**H, "X-IV-Peek": "1"})
        ok(gate.last_seen == 0, "a peek (X-IV-Peek) doesn't count as use")
        await c.get("/iv/files", headers=H)
        ok(time.time() - gate.last_seen < 5, "an ordinary request still does")


asyncio.run(gate_tests())
print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
