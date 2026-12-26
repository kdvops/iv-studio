# IV Studio with no window: the browser is the interface, and the image never installs ComfyUI.
#
# Point IV Studio at a ComfyUI you already run (Settings to ComfyUI, the self-hosted target) and the
# models are downloaded and kept on that machine, never inside this container.
#
#   docker build -t iv-studio .
#   docker run -d -p 127.0.0.1:4188:4188 -e IV_STUDIO_PASSPHRASE=... -v iv-studio-data:/data iv-studio
#
# The build is plain Node, so it cross-builds cleanly for linux/arm64 (an NVIDIA DGX Spark or an
# Apple Silicon Mac) as well as linux/amd64. Build it on the machine that runs the container.

# Node 24 is not a preference: the memory store uses node:sqlite.
FROM node:24-bookworm AS build
WORKDIR /app

# Only the manifests here, so a source edit does not reinstall every dependency.
# --ignore-scripts is safe and deliberate: the two packages with install scripts are the Windows
# installer helper (a dev dependency) and the ffmpeg downloader, which the runtime stage replaces
# with the ffmpeg from its own package manager. Neither is needed to build the app.
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

COPY . .
# electron-vite reads the electron version from node_modules but never runs the binary, which is why
# skipping the electron download in the previous step costs nothing.
RUN npx --no-install electron-vite build

FROM node:24-bookworm-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates ffmpeg \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

# out is the built app, src the headless Electron stand-in it boots through, scripts the launcher,
# resources the shipped workflow files, which sit next to package.json exactly as in a desktop build.
COPY --from=build /app/out ./out
COPY --from=build /app/src ./src
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/resources ./resources

# Everything IV Studio writes lives in /data: the workspace database, saved media, settings and the
# encrypted key store. The image runs as uid 1000, so a bind mount of a folder of your own needs
# chown 1000:1000 on it first, or the first write fails.
RUN mkdir -p /data && chown node:node /data

ENV IV_STUDIO_DATA=/data \
  IV_STUDIO_WEB=1 \
  IV_STUDIO_WEB_HOST=0.0.0.0 \
  IV_STUDIO_WEB_PORT=4188 \
  IV_FFMPEG=/usr/bin/ffmpeg \
  IV_FFPROBE=/usr/bin/ffprobe

USER node
VOLUME ["/data"]
EXPOSE 4188

# /healthz is the one door that answers without a token, which is exactly what a health check wants.
HEALTHCHECK --interval=30s --timeout=10s --start-period=45s --retries=3 \
  CMD node -e "const p=process.env.IV_STUDIO_WEB_PORT||4188;fetch('http://127.0.0.1:'+p+'/healthz').then((r)=>process.exit(r.ok?0:1),()=>process.exit(1))"

CMD ["node", "scripts/run-web.cjs"]
