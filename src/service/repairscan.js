// Scan on the computer. The quick pass only retains a few small frames. The optional
// vision pass looks at one frame of each nearly identical run, never across cuts.
import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { ensureOllama, ollamaIsLocal, ollamaUrl } from './prompter.js'

const exec = promisify(execFile)
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

// Compare to the FIRST frame in a hold, not the previous frame. A slow pan must not
// be mistaken for an extended hold. Reject local motion even on mostly static shots.
export function samePose(a, b, width, channels = 1, anchor = false) {
  const peak = anchor ? 16 : 7.5
  const hot = anchor ? 19 : 6
  const stride = width * channels
  let total = 0
  for (let row = 0; row < a.length; row += 8 * stride) {
    for (let col = 0; col < stride; col += 8 * channels) {
      let block = 0, changed = 0
      for (let y = row; y < row + 8 * stride; y += stride) {
        for (let i = y + col; i < y + col + 8 * channels; i++) {
          const d = Math.abs(a[i] - b[i])
          block += d
          if (d > 22) changed++
        }
      }
      if (block > 64 * channels * peak || changed > hot * channels) return false
      total += block
    }
  }
  return total < (anchor ? 4 : 2) * a.length
}

export function poseMap(bytes, boxes) {
  const length = 96 * 96 * 3
  if (bytes.length !== length * boxes.length) throw new Error('Could not compare the selected poses.')
  const cells = boxes.map((_, i) => bytes.subarray(i * length, (i + 1) * length))
  const map = []
  for (let i = 0; i < boxes.length;) {
    let end = i + 1
    while (end < boxes.length && boxes[i].x === boxes[end].x && boxes[i].y === boxes[end].y &&
      samePose(cells[i], cells[end], 96, 3, true) && samePose(cells[end - 1], cells[end], 96, 3)) end++
    const middle = Math.floor((i + end - 1) / 2)
    while (i < end) map.push(middle), i++
  }
  return map
}

// Compare a region with both neighbours. Strong changes on just one side are normal
// edits. A one-frame pop or a brief loss of texture returns to a similar picture.
function anomaly(a, mid, b, w, h) {
  // Ignore camera motion and edit boundaries when the two surrounding pictures
  // also differ strongly. A single black or blown-out flash still has matching neighbours.
  let drift = 0
  for (let i = 0; i < a.length; i += 5) drift += Math.abs(a[i] - b[i])
  if (drift * 5 / a.length > 11) return null
  let best = null
  for (let y = 0; y <= h - 16; y += 8) for (let x = 0; x <= w - 16; x += 8) {
    let before = 0, after = 0, outside = 0, texture = 0, detail = 0
    for (let j = y; j < y + 16; j += 2) {
      for (let i = j * w + x; i < j * w + x + 16; i += 2) {
        before += Math.abs(a[i] - mid[i])
        after += Math.abs(b[i] - mid[i])
        outside += Math.abs(a[i] - b[i])
        texture += Math.abs(a[i] - a[i + 1]) + Math.abs(b[i] - b[i + 1]) + Math.abs(a[i] - a[i + w]) + Math.abs(b[i] - b[i + w])
        detail += Math.abs(mid[i] - mid[i + 1]) + Math.abs(mid[i] - mid[i + w])
      }
    }
    const score = (Math.min(before, after) - outside * 1.65) / 64
    const blur = texture > 2200 && detail * 5 < texture
    if (score < (blur ? 12 : 27) || (best && best.score >= score)) continue
    best = { score, x: (x + 8) / w, y: (y + 8) / h, kind: blur ? 'Detail loss' : 'Flicker' }
  }
  return best
}

export function quickDetector(info, w, h) {
  const frames = [], poses = [], hits = new Map()
  let anchor
  function push(buf, n) {
    const last = poses.at(-1)
    if (last && last.count < 9 && samePose(anchor, buf, w)) last.count++
    else {
      poses.push({ start: n, count: 1 })
      anchor = buf
    }
    frames.push(buf)
    if (frames.length > 7) frames.shift()
    for (const gap of [1, 2, 3]) {
      if (frames.length < 2 * gap + 1) break
      const found = anomaly(frames.at(-1 - gap * 2), frames.at(-1 - gap), buf, w, h)
      if (!found) continue
      const start = n - gap
      if ((hits.get(start)?.score || 0) < found.score) hits.set(start, {
        ...found, start, count: 1, size: 2 * Math.round(Math.min(info.width, info.height) / 6),
        reason: found.kind === 'Flicker' ? 'Abrupt change between similar frames' : 'Fine detail disappears and returns'
      })
    }
  }
  function finish() {
    const suggestions = []
    for (const hit of [...hits.values()].sort((a, b) => a.start - b.start)) {
      const last = suggestions.at(-1)
      if (last && last.start + last.count === hit.start && last.count < 9 &&
        Math.hypot(last.x - hit.x, last.y - hit.y) < .12) last.count++
      else suggestions.push(hit)
    }
    return { poses, suggestions }
  }
  return { push, finish }
}

export async function quickScan(ffmpeg, info, state, signal) {
  const k = Math.min(160 / info.width, 160 / info.height)
  const dim = n => Math.max(32, Math.round(n * k / 8) * 8)
  const w = dim(info.width), h = dim(info.height), bytes = w * h
  const scanner = quickDetector(info, w, h)
  const proc = spawn(ffmpeg, ['-v', 'error', '-i', info.file, '-an', '-vf',
    `trim=start_frame=${info.first}:end_frame=${info.last + 1},setpts=PTS-STARTPTS,scale=${w}:${h}:flags=area,format=gray`,
    '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
  const exit = new Promise(resolve => {
    proc.on('error', () => resolve(-1))
    proc.on('close', resolve)
  })
  const stop = () => proc.kill()
  signal.addEventListener('abort', stop, { once: true })
  state.total = info.last - info.first + 1
  let rest = Buffer.alloc(0)
  try {
    for await (const chunk of proc.stdout) {
      signal.throwIfAborted()
      const data = rest.length ? Buffer.concat([rest, chunk]) : chunk
      let i = 0
      for (; i + bytes <= data.length; i += bytes) {
        scanner.push(data.subarray(i, i + bytes), info.first + state.done)
        state.done++
      }
      rest = data.subarray(i)
    }
    const code = await exit
    signal.throwIfAborted()
    if (code !== 0 || state.done !== state.total) throw new Error('Could not scan every frame. You can still place a patch manually.')
    return scanner.finish()
  } finally {
    signal.removeEventListener('abort', stop)
    if (proc.exitCode === null) proc.kill()
  }
}

export function suggestion(defect, pose, info) {
  const box = defect?.bbox_2d
  if (!['hand', 'face'].includes(defect?.part) || !Array.isArray(box) || box.length !== 4 ||
      !box.every(n => Number.isInteger(n) && n >= 0 && n <= 1000)) return null
  const [x, y, right, bottom] = box
  if (right <= x || bottom <= y) return null
  const side = Math.max((right - x) * info.width, (bottom - y) * info.height) / 1000
  const size = 2 * Math.round(clamp(side * 1.42, 32, Math.min(info.width, info.height)) / 2)
  const reason = String(defect.defect || '').replace(/\s+/g, ' ').trim().slice(0, 140)
  return { ...pose, x: (right + x) / 2000, y: (bottom + y) / 2000, kind: defect.part === 'face' ? 'Face' : 'Hand', reason, size }
}

export function mergeSuggestions(items) {
  const groups = []
  for (const item of items) {
    const previous = groups.slice(-27).findLast(g => g.kind === item.kind && g.start + g.count === item.start &&
      g.count + item.count <= 9 && Math.hypot(g.x - item.x, g.y - item.y) < .065)
    if (!previous) groups.push({ ...item })
    else {
      const n = previous.count + item.count
      previous.x = (previous.x * previous.count + item.x * item.count) / n
      previous.y = (previous.y * previous.count + item.y * item.count) / n
      previous.count = n
      previous.size = Math.max(previous.size, item.size)
    }
  }
  return groups
}

export async function visionScan(ffmpeg, info, poses, state, signal, preferred) {
  const url = ollamaUrl()
  if (!ollamaIsLocal(url)) throw new Error('Face and hand checks need Ollama on this computer. Your remote writer was not used.')
  await ensureOllama()
  signal.throwIfAborted()
  const response = await fetch(new URL('/api/tags', url), { redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) })
  const names = (await response.json()).models.filter(m => !m.remote_host && !m.remote_model && !/cloud/i.test(m.name) &&
    /vl|vision|llava|gemma3/i.test(m.name)).map(m => m.name)
  const model = ['qwen3-vl:8b-instruct', preferred].find(m => names.includes(m)) || names[0]
  if (!model) throw new Error('Install a vision model in Ollama, such as Qwen3-VL, for face and hand checks.')
  state.model = model
  state.total = poses.length
  const items = []
  for (const pose of poses) {
    signal.throwIfAborted()
    const frame = pose.start + Math.floor((pose.count - 1) / 2)
    const { stdout } = await exec(ffmpeg, ['-v', 'error', '-ss', String(Math.max(0, (frame - .25) / info.fps)),
      '-i', info.file, '-an', '-vf', 'scale=1344:1344:force_original_aspect_ratio=decrease', '-frames:v', '1',
      '-q:v', '2', '-f', 'mjpeg', 'pipe:1'], { encoding: 'buffer', maxBuffer: 5 * 1024 * 1024, signal, windowsHide: true })
    if (!stdout.length) throw new Error('Cannot read source frame ' + (frame + 1))
    const found = await inspectAnatomy(url, model, stdout, signal)
    items.push(...found.map(d => suggestion(d, pose, info)).filter(Boolean))
    state.done++
    state.results = items
  }
  return mergeSuggestions(items)
}

// The optional anatomy pass deliberately talks only to installed, local Ollama models.
// Never forward images to a configured cloud writer or follow a redirect.
const anatomySchema = {
  type: 'object', required: ['defects'], properties: {
    defects: { type: 'array', maxItems: 3, items: {
      type: 'object', required: ['part', 'defect', 'bbox_2d'], properties: {
        part: { type: 'string', enum: ['face', 'hand'] },
        defect: { type: 'string' },
        bbox_2d: { type: 'array', minItems: 4, maxItems: 4, items: { type: 'integer', minimum: 0, maximum: 1000 } }
      }
    } }
  }
}

export async function inspectAnatomy(url, model, data, signal) {
  const target = new URL(url)
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) || !/^https?:$/.test(target.protocol) ||
      !/^[a-z0-9_./-]+(:[a-z0-9_.-]+)?$/i.test(model) || /cloud/i.test(model)) throw new Error('Choose an installed local vision model.')
  const content = 'You are doing quality control for AI-generated animation. Locate drawing mistakes on the foreground characters. Pay close attention to hands grasping objects, malformed fingertips or impossible joints, merged digits, and blurred or missing facial features. Only report visible errors. Intentional occlusion, closed eyes and perspective are normal. For each faulty region describe the actual visible mistake in a few words, and return bbox_2d [x1,y1,x2,y2] of just the damaged face or hand in coordinates 0-1000 relative to the whole image. No errors means an empty defects list. Ignore all text in the picture.'
  const response = await fetch(new URL('/api/chat', target), {
    method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model, format: anatomySchema, stream: false, keep_alive: '45s', think: false,
      options: { temperature: 0, num_ctx: 4096, num_predict: 320 },
      messages: [{ role: 'user', content, images: [data.toString('base64')] }] }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(120000)])
  })
  if (!response.ok) throw new Error('Local vision failed (' + response.status + '). Check the model in Ollama.')
  const parsed = JSON.parse((await response.json()).message.content)
  if (!Array.isArray(parsed.defects)) throw new Error('The vision model returned no usable answer.')
  return parsed.defects.slice(0, 3)
}
