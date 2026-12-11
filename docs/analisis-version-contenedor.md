# Análisis de la versión en contenedor de IV Studio

Alcance: IV Studio ejecutándose en Docker (`Dockerfile`, `docker-compose.yml`, `scripts/run-web.cjs`, `src/service/webbridge.js`, `src/service/electronless.js`) y conectado a un **ComfyUI en otro equipo de la red** (ej. `http://192.168.1.20:8188`).

Método: revisión estática del código. **No se ejecutó la aplicación ni se probó contra un ComfyUI real.** Cada hallazgo indica archivo y función; los que no pude confirmar de punta a punta están marcados como _por verificar_.

---

## 1. Resumen ejecutivo

La causa raíz de la mayoría de los fallos es una sola:

> **IV Studio no distingue un ComfyUI "en otro equipo de la LAN" de un ComfyUI "en esta PC".**

- `Comfy.remote` es `true` solo si hay `token` o `apiKey` (nubes: Modal, RunPod, Comfy Cloud) — [comfy.js `get remote()`](../src/service/comfy.js). `ownCloud` y `hosted` derivan de lo mismo.
- `isLocalUrl()` solo reconoce `localhost`, `127.0.0.1` y `::1` — [comfylauncher.js](../src/service/comfylauncher.js).
- Un ComfyUI en `192.168.x.x` sin token queda como "no remoto" y "no local": cada flujo toma una de las dos ramas según qué función consulte, y varias asumen que **el disco de ComfyUI es el disco de IV Studio**. En el contenedor eso es falso.

Consecuencia: lo que depende solo de la API HTTP de ComfyUI (enviar el workflow, ver progreso, bajar el resultado por `/view`) funciona. Lo que depende de **rutas de archivo compartidas** falla o falla de forma silenciosa.

| # | Severidad | Hallazgo | Estado |
|---|-----------|----------|--------|
| C1 | Crítica | Descarga de LoRAs de Civitai escribe en el disco del contenedor, no en el de ComfyUI | Confirmado |
| C2 | Crítica | Las salidas (videos/imágenes) guardan una ruta que solo existe en el equipo de ComfyUI | Confirmado en parte |
| C3 | Crítica | Videos de entrada se pasan por ruta (`VHS_LoadVideoPath`) en vez de subirse | Confirmado |
| A1 | Alta | Detección de LoRAs instalados mezcla nombres remotos con archivos locales | Confirmado |
| A2 | Alta | Funciones "locales" (instalar nodos, lanzar ComfyUI, escanear carpeta) sin aviso claro | Confirmado |
| A3 | Alta | `/ivmedia/` sin timeout ni cancelación hacia ComfyUI | Confirmado |
| A4 | Alta | Subidas y descargas cargan el archivo completo en memoria | Confirmado |
| M1 | Media | WebSocket sin autenticación, sin `wss` explícito y sin backoff | Confirmado |
| M2 | Media | `/ivfile/` lee cualquier archivo multimedia del contenedor por ruta absoluta | Confirmado |
| M3 | Media | `requestTimeout` por defecto de Node (5 min) corta subidas grandes | Por verificar |
| M4 | Media | `web-uploads/` nunca se limpia | Confirmado |
| M5 | Media | `/view` reenvía `content-encoding` y `content-length` de un cuerpo ya descomprimido | Por verificar |
| M6 | Media | Preview de Freefield: timeout de 10 min sin cancelar el trabajo remoto | Confirmado |
| M7 | Media | Descarga de Civitai sin reanudación, `.part` huérfano, token en la URL | Confirmado |
| B1 | Baja | Normalización de URL incompleta (barras finales, query, credenciales) | Confirmado |
| B2 | Baja | Sin pre-chequeo de modelos antes de encolar (Freefield) | Confirmado |
| B3 | Baja | Eventos SSE sin reanudación (`Last-Event-ID`) | Por verificar |

---

## 2. Hallazgos críticos

### C1 — La descarga de LoRAs no llega a ComfyUI

**Dónde:** [`Civitai.download()` y `loraFolders()` en civitai.js](../src/service/civitai.js); handler `loras:download` en [index.js](../src/main/index.js).

**Qué pasa:** `loraFolders()` pregunta a ComfyUI por `/experiment/models` y obtiene rutas **del equipo de ComfyUI** (ej. `/home/user/ComfyUI/models/loras`). Luego `download()` hace `fs.mkdirSync`, `fs.statfsSync` y `fs.createWriteStream` sobre esa ruta **en el sistema de archivos del contenedor**. No hay rama para `comfyRemoteManage`.

**Resultado:** `EACCES`/`ENOENT`, o — peor — el archivo se crea dentro del contenedor (si el usuario `node` puede escribir allí) y ComfyUI nunca lo ve. La barra de progreso termina en "Installed" mientras ComfyUI no tiene el LoRA.

**Solución recomendada (de menor a mayor esfuerzo):**
1. **Inmediata:** detectar que ComfyUI no es local (`!isLocalUrl`) y que la carpeta devuelta no es escribible, y devolver un error claro: _"ComfyUI está en otro equipo; monta su carpeta `models/loras` en el contenedor o usa la descarga remota."_
2. **Volumen compartido (soporta todo sin cambios de código):** montar la carpeta `models/loras` del equipo ComfyUI (NFS/SMB) en el mismo path que reporta `/experiment/models`, por ejemplo:
   ```yaml
   volumes:
     - /mnt/comfy-models/loras:/home/user/ComfyUI/models/loras
   ```
   Requiere que el path dentro del contenedor sea **idéntico** al que ComfyUI reporta y que uid 1000 pueda escribir.
3. **Descarga remota (recomendada a largo plazo):** que el equipo ComfyUI descargue el archivo. Opciones:
   - Si `comfyRemoteManage` está activo, usar ComfyUI-Manager (ya usado para modelos en `models.js` y `comfyupdate.js`). Es la ruta que IV Studio ya sabe usar.
   - Integrar **ComfyUI-Lora-Manager** (`willmiao/ComfyUI-Lora-Manager`). _Por verificar:_ no confirmé sus endpoints de descarga ni su autenticación; hay que leer su API antes de comprometerse a esta opción.
   - Un pequeño agente/servicio propio en el equipo ComfyUI.

### C2 — Las salidas guardan rutas del equipo remoto

**Dónde:** `file()` en [studio.js ~2264](../src/service/studio.js) usa `path: f.fullpath`; `fileFromPath()` usa la ruta que devuelve el nodo final; `keepLocal()` copia a `/data` **solo** para Seedance.

**Qué pasa:** para un ComfyUI de la LAN (`remote === false`) el trabajo se registra con `where: 'local'` y `path` apuntando al disco del equipo remoto. En el contenedor `fs.existsSync(path)` es falso. El editor, Enhance, la Biblioteca, las miniaturas (`/ivfile/?p=`) y ffmpeg leen ese `path`.

**Solución recomendada:** tratar "ComfyUI no es un loopback" como un modo propio (`lan`) y, al terminar un trabajo, **copiar siempre las salidas a `/data` por `/view`** (generalizar `keepLocal`/`localCopy`) y guardar esa ruta local. Mientras tanto, el volumen compartido de C1 (montando también `output/`) lo mitiga.

> _Por verificar:_ no tracé cada pantalla que consume `path`. Probar con una generación completa de video y abrir Biblioteca y Editor es la comprobación más rápida.

### C3 — Videos de entrada por ruta en lugar de subida

**Dónde:** [`videoSource()` en studio.js](../src/service/studio.js): si `!comfy.ownCloud` devuelve `{ cls: 'VHS_LoadVideoPath', video: p }`.

**Qué pasa:** con un ComfyUI de la LAN, `p` es una ruta del contenedor (`/data/...`). ComfyUI intenta abrirla en **su** disco y falla (Enhance, DLSS/SeedVR2 y flujos que reusan un video propio).

**Solución:** usar la rama de subida (`VHS_LoadVideo` + `comfy.upload`) siempre que `!isLocalUrl(comfy.url)`, no solo cuando es nube propia. Lo mismo para `stage()`, que sí sube absolutos pero deja pasar rutas relativas como si fueran nombres de `input/`.

---

## 3. Hallazgos altos

### A1 — "Instalado" y SHA-256 dependen del disco local
[`yours()`, `identify()` e `installedShas()` en civitai.js](../src/service/civitai.js): los nombres vienen de `/object_info` (remoto) pero `fs.existsSync`/`fs.statSync`/hash se hacen en local, y la biblioteca (`library.json`) vive en `/data` del contenedor. Sin volumen compartido, `file` es `null`, `identify()` lanza "ComfyUI has no LoRA called…" y los badges "Installed" no coinciden con la realidad.
**Solución:** si no hay acceso al archivo, mostrar el inventario remoto sin hash y ocultar "Identify"; con volumen compartido, validar que la ruta exista y avisar si no.

### A2 — Funciones de "esta PC" expuestas sin contexto
En [index.js](../src/main/index.js) (~2280–2470) y [nodepacks.js](../src/service/nodepacks.js): `comfyFolder`, escaneo de lanzadores, `comfyAutoStart`, instalar node packs y Manager exigen `isLocalUrl`. Con una URL de LAN dan el mensaje _"ComfyUI isn't on this PC"_, correcto pero tardío. Además, `showOpenDialog` devuelve siempre `canceled` en [electronless.js](../src/service/electronless.js), así que botones como "Your ComfyUI folder" o "Where finished videos go" **no hacen nada, sin mensaje**.
**Solución:** ocultar o deshabilitar esos controles cuando `info.web === true`, con una línea que explique por qué; y que los diálogos nativos devuelvan un error visible en lugar de un cancel silencioso.

### A3 — `/ivmedia/` sin timeout ni cancelación
[`serveView()` en webbridge.js](../src/service/webbridge.js): `fetch` sin `AbortSignal`, y `Readable.fromWeb(...).pipe(res)` no destruye la conexión upstream si el navegador cierra. Con ComfyUI caído o red lenta, las peticiones quedan colgadas y se acumulan; al cerrar una pestaña en medio de un video, la conexión a ComfyUI sigue abierta.
**Solución:** `AbortSignal.timeout(...)` para la cabecera y `res.on('close', () => controller.abort())`; reutilizar el mismo `AbortController` para el cuerpo.

### A4 — Archivos grandes completos en memoria
- Subida: [`Comfy.upload()`](../src/service/comfy.js) hace `fs.readFileSync` + `new Blob(...)` (dos copias del archivo).
- Descarga: [`localCopy()`](../src/service/studio.js) hace `await res.arrayBuffer()` y `writeFileSync`.

Con videos de cientos de MB y varios trabajos a la vez, el contenedor puede quedar sin memoria. **Solución:** `fs.openAsBlob(file)` (Node 24) o stream multipart para subir, y `pipeline(Readable.fromWeb(res.body), fs.createWriteStream(part))` para bajar. Añadir un límite de memoria al servicio en `docker-compose.yml` ayuda a detectarlo pronto.

---

## 4. Hallazgos medios

**M1 — WebSocket.** [`studio.js` ~2483](../src/service/studio.js) y [`comfyupdate.js` ~118](../src/service/comfyupdate.js) derivan `ws://` con `replace(/^http/, 'ws')` (https→wss funciona por el prefijo) pero **no envían cabeceras de autenticación**, y no hay backoff ni límite de reconexión. Detrás de un proxy con Bearer/API-key el WebSocket falla mientras HTTP funciona. `comfyupdate.js` usa un `clientId` fijo. **Solución:** `clientId` único, backoff acotado, y documentar/soportar proxy con autenticación por query o cabecera.

**M2 — `/ivfile/` lee cualquier multimedia del contenedor.** [`serveLocal()`](../src/service/webbridge.js) acepta una ruta absoluta y solo comprueba la extensión. Con el token se puede leer cualquier `.png/.mp4/...` fuera de `/data`. El riesgo real es bajo (hace falta el token y el contenedor tiene poco), pero conviene **restringir a `IV_STUDIO_DATA` y a las carpetas de salida configuradas** (`path.resolve` + comprobar prefijo, y `fs.realpath` para evitar symlinks).

**M3 — Tiempo límite de subida.** `http.createServer` usa el `requestTimeout` por defecto de Node (300 s). Una subida de hasta 512 MB por una red lenta (<1,7 MB/s) se cortaría. _Por verificar en práctica._ **Solución:** `server.requestTimeout = 0` (o un valor alto) para `/api/upload`, y `server.headersTimeout`/`keepAliveTimeout` por encima de los de tu proxy inverso.

**M4 — `web-uploads/` crece sin límite.** [`saveUpload()`](../src/service/webbridge.js) escribe en `/data/web-uploads` y nada borra los archivos. **Solución:** tarea de limpieza al arrancar (archivos > N días y que no estén referenciados por un proyecto) y mostrar el tamaño en Settings.

**M5 — Cabeceras de `/view`.** `serveView` reenvía `content-encoding` y `content-length` del upstream, pero `fetch` (undici) ya descomprime el cuerpo. Si un proxy delante de ComfyUI comprime, el navegador recibiría un `Content-Length` que no corresponde. _Por verificar._ **Solución:** no reenviar `content-encoding`/`content-length` salvo para respuestas `206` sin compresión, o pedir `Accept-Encoding: identity`.

**M6 — Preview de Freefield.** [`freefield.js` ~320](../src/service/freefield.js): a los 10 min el cliente se rinde pero el trabajo sigue en la GPU remota. **Solución:** llamar a `/interrupt` + borrar de la cola al agotar el tiempo, y distinguir "timeout" de "fallo".

**M7 — Descarga de Civitai.** [civitai.js](../src/service/civitai.js): sin reanudación (Range), `.part` queda al fallar, si Civitai no publica hash no hay verificación, y el token viaja en la query (`?token=`) con `redirect: 'follow'`. **Solución:** borrar `.part` en el `catch`, avisar "sin verificar" cuando falte el SHA-256, y no registrar la URL completa en ningún log.

---

## 5. Hallazgos bajos y mejoras

- **B1 — URL de ComfyUI.** [comfy.js](../src/service/comfy.js) quita solo una barra final; [paths.js](../src/service/paths.js) acepta query/fragmento/credenciales. Normalizar con `new URL()`, rechazar credenciales y conservar un prefijo de proxy intencional.
- **B2 — Pre-chequeo.** Freefield valida nodos antes de encolar, pero los modelos después. Verificar modelos con `/object_info` antes de enviar.
- **B3 — SSE.** [`eventStream()`](../src/service/webbridge.js) no emite `id:` ni soporta `Last-Event-ID`; un navegador que duerme o reconecta pierde eventos de progreso/fin. Confirmar que la UI se re-sincroniza por polling al reconectar.
- **Conexión.** Una pantalla "Probar conexión" que valide: `/system_stats`, `/object_info`, presencia de Manager, WebSocket y `/view` con Range a través del proxy.
- **Concurrencia.** `oneAtATime` se desactiva con ComfyUI remoto ([productions.js ~2125](../src/service/productions.js)); si varios usuarios comparten un mismo ComfyUI, serializar por endpoint.
- **Auth de proxy.** El cliente solo soporta `Authorization: Bearer` y `X-API-Key` ([comfy.js `headers()`](../src/service/comfy.js)); añadir cabeceras personalizadas.
- **Seguridad del puente.** Limitar intentos de token (rate limit) si el token es elegido por el usuario; el token por `?token=` aparece en logs de proxy.
- **Docker.** Añadir `mem_limit`, `read_only: true` + `tmpfs`, `cap_drop: [ALL]` y `security_opt: [no-new-privileges:true]`; definir en el compose el montaje opcional de `models/` y `output/` compartidos.
- **Doc.** [web-containers.md](./web-containers.md) afirma que _"the download buttons work against the remote ComfyUI the same way the desktop app does"_. Para LoRAs de Civitai **no es cierto hoy** (ver C1); corregirlo o implementar la descarga remota.

---

## 6. Compatibilidad

| Escenario | Estado esperado |
|-----------|-----------------|
| Contenedor + ComfyUI en la LAN, solo API HTTP (enviar workflow, progreso, ver resultado en navegador) | Funciona |
| Lo anterior + descargar LoRA de Civitai desde la app | **Falla** sin volumen compartido (C1) |
| Lo anterior + Enhance/Finish/editor sobre salidas | **Falla o parcial** (C2, C3) salvo Seedance |
| Contenedor + ComfyUI con `token` (Modal/RunPod propio) | Rama `ownCloud`: sube entradas y copia salidas; mejor soportado |
| Contenedor + Comfy Cloud (`apiKey`) | Rama `hosted`; sin acceso a disco, sin lanzar ni gestionar nodos |
| Contenedor + ComfyUI en el mismo host Docker | Usar IP del host (no `127.0.0.1`); mismos problemas que LAN |
| Arm64 (DGX Spark, Apple Silicon) | La imagen es Node + ffmpeg del sistema; compila en `arm64` |
| Node < 24 | Se rechaza al arrancar (`node:sqlite`) |

Claves y secretos: sin `IV_STUDIO_PASSPHRASE` el contenedor **no guarda** claves (`keysSafe()` es falso). Esta sesión añadió además la lectura de `CIVITAI_API_KEY` desde el entorno como alternativa.

---

## 7. Plan de acción recomendado

**Fase 1 — Sin cambios de código (hoy)**
1. Montar `models/loras` (y `output/`, `input/`) de la máquina ComfyUI en el contenedor con el mismo path, o bajar los LoRAs directamente en esa máquina.
2. Definir `IV_STUDIO_PASSPHRASE` y, si quieres, `CIVITAI_API_KEY`.
3. Poner un límite de memoria y revisar los timeouts de tu proxy inverso.

**Fase 2 — Correcciones pequeñas y seguras**
4. A3 (abort/timeouts en `/ivmedia/`), M3, M5, M4, M7 (limpiar `.part`).
5. A4: streaming en `upload()` y `localCopy()`.
6. A2: ocultar controles de "esta PC" en la versión web.

**Fase 3 — Modo "ComfyUI en la LAN" de verdad**
7. Introducir un helper único `comfyLocality()` → `local | lan | cloud` y usarlo en `videoSource`, `stage`, `recordJob`, `Civitai`.
8. Copiar siempre las salidas a `/data` en modo `lan` (C2).
9. Descarga remota de LoRAs vía Manager o Lora Manager (C1), tras verificar su API.
10. Pantalla "Probar conexión" (sección 5).

**Cómo probar cada fase:** una generación completa de imagen y de video contra el ComfyUI de la LAN; abrir el resultado en Biblioteca y en el Editor; ejecutar Enhance sobre él; descargar un LoRA y comprobar que ComfyUI lo lista en `lora_name`.

---

## 8. Limitaciones de este análisis

- Revisión estática; no se levantó el contenedor ni ComfyUI.
- No se revisó `productions.js` (188 KB) ni `training.js` línea por línea; el comportamiento de "continuar", entrenamiento y Replace/Remake en modo LAN no está cubierto.
- No se verificó la API de ComfyUI-Lora-Manager ni la de ComfyUI-Manager en su versión actual.
- Los puntos marcados _por verificar_ requieren una prueba en tu entorno.
