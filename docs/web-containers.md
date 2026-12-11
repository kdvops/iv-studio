# IV Studio in a browser

IV Studio has two doors over the same engine. The desktop app opens a window; the browser door serves the identical pages and the identical — video production flow → script, shot list, keyframes, picture, video, music, cutting · over HTTP, with no window and no Electron on screen. Nothing about a project differs between the two: same services, same settings, same ComfyUI.

This exists so IV Studio can live in a container on a machine you reach over a network, while the heavy work stays on the GPU box that already runs ComfyUI.

## Run the browser door on this PC

```bash
npm run web          # build the pages, then serve them
```

Or split the two steps when you rebuild the pages only now and then:

```bash
npm run web:build
npm run web:start
```

Then open http://127.0.0.1:4188 and enter the token IV Studio prints in its log:

```
IV Studio web token: 7m1Q...
```

Node 24 or newer is required: the memory store uses `node:sqlite`. The launcher checks this and refuses to start on an older runtime.

| Variable | Default | What it decides |
| --- | --- | --- |
| `IV_STUDIO_WEB` | `1` in the launcher | Opens the web door at all. |
| `IV_STUDIO_WEB_HOST` | `0.0.0.0` in the launcher | Where it listens. Use `127.0.0.1` to keep it on this machine. |
| `IV_STUDIO_WEB_PORT` | `4188` | The port. |
| `IV_STUDIO_WEB_TOKEN` | none | The token. Without one, IV Studio makes its own and keeps it in the data folder. |
| `IV_STUDIO_WEB_SECURE_COOKIE` | off | Marks the session cookie secure — set it only behind HTTPS. |
| `IV_STUDIO_DATA` | the usual user folder | Where projects, media, settings and the key store live. |
| `IV_STUDIO_PASSPHRASE` | none | Encrypts saved API keys. Without it, keys are not kept. |

A switch in that table reads `1`, `true`, `yes` or `on` as on, and `0`, `false`, `no`, `off` or
nothing at all as off, so `IV_STUDIO_WEB_SECURE_COOKIE=0` means off.

Leave `IV_STUDIO_WEB_TOKEN` empty and IV Studio makes a token of its own and keeps it in
`.web-token` inside the data folder, so a restart, a rebuild or a fresh deploy keeps the
login your browser saved. That file is only as secret as the volume holding it. A token you
put in `.env` wins over it and is never written down, and `.env` stays out of git either way.

## ComfyUI stays where it already is

A container holds no ComfyUI, no models and no GPU driver. In **Settings — ComfyUI**, choose the self-hosted or on-your-network target and give it the real address of the machine that runs ComfyUI:

```
http://192.168.1.20:8188
```

Not `127.0.0.1`: inside a container that address is the container itself, where nothing is listening. On your own PC, where IV Studio and ComfyUI share a machine, `127.0.0.1` is correct as always.

IV Studio submits workflows and queries model inventories through ComfyUI's API. Some downloads can use
ComfyUI-Manager remotely, but Civitai LoRA downloads write directly to the filesystem path returned by
ComfyUI. For a remote ComfyUI that path must also be mounted in the IV Studio container and point to
the same storage; otherwise the download can fail or land on the wrong machine.

The included Compose configuration mounts `//10.0.0.111/modelos` at `/opt/ComfyUI/models`, matching
the first LoRA path reported by this installation of ComfyUI. Set `SMB_USER` and `SMB_PASSWORD` in
`.env` before starting it. The share must permit those credentials to write; Docker stores the password
in the volume options, visible to Docker administrators. Values containing `$` should be single-quoted
in `.env`; commas cannot be used in these CIFS mount options. Adapt both the share and the container
mount target when using a different ComfyUI installation. This mount does not share ComfyUI's input
or output folders.

On the LoRAs page, **Scan ComfyUI for LoRAs** indexes the files ComfyUI lists, including files
installed outside IV Studio. It reads them to calculate SHA-256 hashes, caches the results in `/data`,
and refreshes the installed badges; the first scan can take a long time over a network share. A
changed file is checked again. Inaccessible model folders are reported and must be mounted before
the scan can finish. Civitai versions without a published SHA-256 cannot be identified this way.
If the duplicate check is incomplete, downloading requires an explicit confirmation.

In Setup's Optional tools, the downloaded count includes only models ComfyUI reports as present;
queued and active downloads are shown separately. For a network ComfyUI, IV Studio also checks the
loader inventory before reporting a model download as complete. If the file was saved but ComfyUI
cannot see it, check the shared mount and the required loader, then use **Check again**.

Keep port 8188 closed to the internet. It has no authentication: reach it from your LAN or a VPN, and let only IV Studio’s own port be published.

## Run it in a container

```bash
cp .env.example .env   # fill in the token and the passphrase
docker compose up -d --build
```

Open http://127.0.0.1:4188.

Compose builds the image, publishes `4188` on `127.0.0.1` only, and keeps IV Studio's data in
`./data`, mounted at `/data`. The separately mounted SMB models share must be reachable for the
container to start. An older installation may still have an unused `iv-studio-data` named volume;
keep it until its contents have been migrated and verified.

The image is plain Node plus ffmpeg, so it builds for `linux/arm64` as well as `linux/amd64` — an NVIDIA DGX Spark or an Apple Silicon Mac included. Build it on the machine that will run it:

```bash
docker build -t iv-studio .
```

Two things about that image are worth knowing:

- **ffmpeg comes from the distribution.** The build skips the dependency install scripts, so no ffmpeg is downloaded from GitHub; the runtime stage installs it with `apt-get` and points `IV_FFMPEG` and `IV_FFPROBE` at `/usr/bin`.
- **It runs as uid 1000.** A named volume takes that automatically. A bind mount keeps the owner the folder has on the host, so create it first:

```bash
sudo mkdir -p ./data && sudo chown 1000:1000 ./data
```

The launcher confirms at start that `IV_STUDIO_DATA` exists and is writable, and stops with that `uid 1000` hint rather than failing later on the first saved file.

Compose opens the door on `0.0.0.0` so the published port can reach it, yet the log still reads
`http://127.0.0.1:4188`. That is on purpose: the log prints an address a person can open, not the
wildcard the socket bound to.

## Reach it from anywhere

Publish loopback and put something you trust in front of it. A reverse proxy that terminates TLS, or Tailscale so the address is only yours, both work; the container needs to know nothing about certificates. Once the address you open is HTTPS, set `IV_STUDIO_WEB_SECURE_COOKIE=1` so the session cookie cannot travel in the clear.

Binding `0.0.0.0` and opening the port to your network or the internet is possible and not recommended. The token protects the door, but it is one secret, and the app can reach your ComfyUI and your files.

`GET /healthz` answers without a token and is what the image’s health check uses. Every other route needs the token, which the browser keeps in the `ivstudio_web` cookie after the first visit. For scripts, send it as `Authorization: Bearer`, as `x-ivstudio-token`, or as `?token=`.

`?token=` is how you hand someone a link that works from a cold browser. The server answers `303`,
sets the `ivstudio_web` cookie and drops the token from the address, so the secret ends up in the
cookie once instead of in the person’s history. The cookie is `HttpOnly` and `SameSite=Lax`,
which is also why a plain `<video>` tag plays media with no query string.

A proxy may serve IV Studio under a path, but it has to strip that path before forwarding. The pages
only ever ask for root-relative addresses, `/assets/...` and `/api/call` and `/ivmedia/...`, and a
deep link such as `.../projects` opens the same screen the desktop opens. A proxy that keeps its
prefix forwards `/iv/assets/...`, and every asset 404s.

Two answers are worth knowing before writing a script or a check:

- Anything under `/api/` answers **JSON, never the page**. A mistyped `/api/cal` returns a JSON `404`,
  so a typo reads as a broken call rather than as an app that loaded.
- This server’s token stays on this server. `/ivmedia/` fetches from ComfyUI with the token
  taken back out, so a browser request never carries it to the GPU box.

Docker Desktop republishes the port through its own proxy, which rewrites `Connection`. A response
that hangs up on purpose can therefore look like a reset to the browser; the app’s log keeps the
reason.

## How large a request may be

| Limit | Size | Route |
| --- | --- | --- |
| A call | 64 MB | `POST /api/call` — prompts, JSON, workflow payloads. |
| An upload | 512 MB | `POST /api/upload` — a picture or a clip from the browser picker. |
| A form | 64 KB | `POST /api/token` — the one page typed by hand. |

The pages check the size of a chosen file before reading it, so an oversized clip is refused on
screen with its own name instead of after the browser has spent a minute pushing it.

A refusal over size closes its connection on purpose. The answer has to be the last word on a socket
the client may still be writing on, so IV Studio first drains what is already in flight for up to 15
seconds and then hangs up; a client that keeps writing past that is reset rather than served. Nothing
is half-saved: a refused upload is written to a temporary file and deleted, never renamed into the
data folder.

## What lives in the data folder

`/data` (or your user folder outside a container) holds the workspace database, saved media and video, settings, the activity log, the encrypted key store and - unless a token was set in the environment - `.web-token`. Back it up as one folder: the token travels with the work, so a restore keeps every login working.

`IV_STUDIO_PASSPHRASE` is the difference between a restorable key store and an empty box: the saved provider and ComfyUI keys cannot be decrypted without the exact phrase. Keep it somewhere other than the volume, and do not change it in place — set a new one and re-enter the keys.

## What a browser does differently

The desktop app and the browser door share the flow. A handful of things genuinely need an operating system, so they answer honestly instead of pretending:

- **Saving and opening files.** The app cannot pop a native dialog in a container, so choosing files uses the browser’s own picker and uploads them; generated media opens in a browser tab.
- **Buttons that visit a provider’s website** — to read a price, sign up or copy an API key — have no browser to open in a container. They report the address in the log so you can paste it yourself.
- **Starting a ComfyUI that lives on this PC** has nothing to start in a container. Use a ComfyUI that already runs elsewhere, as above.
- **The desktop updater** does not apply. With a container, a new image is the update: rebuild and restart.
- **Menu shortcuts and window zoom** belong to the window, so they stay with the desktop app. Keyboard shortcuts inside the pages work in the browser.
