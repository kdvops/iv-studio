// Frame numbers stay in source coordinates even when the timeline clip is trimmed.
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { quickScan, visionScan, poseMap } from './repairscan.js'
import { NB3_HF, NB3_COMFY_USD, NB3_NODE, nb3CliPriceParams } from './nanobanana3.js'
import { falFamilyOf, falPicturePrice } from './fal.js'
import { probe } from './media.js'

const exec = promisify(execFile)
const even = n => 2 * Math.round(n / 2)
const check = (ok, message) => { if (!ok) throw new Error(message) }

// Who redraws the grid: ChatGPT Images through Codex (on the person's ChatGPT plan), or Nano Banana 3 on whichever of
// their own providers they pick (Higgsfield plan credits, a fal.ai key, Comfy credits), each priced and confirmed first.
export const ENGINES = {
  codex: { model: 'chatgpt-images', label: 'ChatGPT Images · Codex', paid: false },
  hf: { model: 'hf-nano-banana-3', label: 'Nano Banana 3 · Higgsfield plan', paid: true },
  fal: { model: 'fal-nano-banana-3', label: 'Nano Banana 3 · fal.ai key', paid: true },
  comfy: { model: 'comfy-nano-banana-3', label: 'Nano Banana 3 · Comfy credits', paid: true }
}

export function layout(info, { start, size, points }) {
  check(Array.isArray(points) && points.length >= 1 && points.length <= 9 && Number.isInteger(start) &&
    start >= info.first && start + points.length - 1 <= info.last, 'Choose 1 to 9 frames inside the clip.')
  check(Number.isInteger(size) && size >= 32 && size % 2 === 0 && size <= Math.min(info.width, info.height), 'Invalid patch size.')
  const boxes = points.map(({ x, y }) => {
    check(Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= 1 && y >= 0 && y <= 1, 'Place each patch inside the picture.')
    const edge = (center, span) => Math.max(0, Math.min(span - size, even(center * span - size / 2)))
    return { x: edge(x, info.width), y: edge(y, info.height) }
  })
  return { start, size, boxes }
}

// The clean frame next to the damage: the one just before, or the one just after when the damage starts the clip.
// thumbs: small grey copies { n: Buffer } of the frames around the range. A frame from another shot, or one the scan
// flagged as damaged too, is never used. The two outer frames also vouch for each other, since the damaged frame itself
// can look nothing like either (a flash, a black frame).
export function neighbourOf({ start, count, first, last }, thumbs, flagged = []) {
  const before = start - 1, after = start + count
  const usable = n => n >= first && n <= last && thumbs[n] && !flagged.some(h => n >= h.start && n < h.start + h.count)
  const near = (a, b) => {
    if (!thumbs[a] || !thumbs[b]) return false
    let sum = 0
    for (let i = 0; i < thumbs[a].length; i++) sum += Math.abs(thumbs[a][i] - thumbs[b][i])
    return sum / thumbs[a].length < 18
  }
  if (usable(before) && (near(before, start) || near(before, after))) return { frame: before, side: 'before' }
  if (usable(after) && (near(after, after - 1) || near(before, after))) return { frame: after, side: 'after' }
  return null
}

// Keep the crop and its inverse together. The last frame fills spare cells, never the next shot.
function cropFilters({ start, size, boxes }) {
  const axis = key => boxes.reduceRight((rest, b, i) => `if(eq(n,${i}),${b[key]},${rest})`, '0')
  return [`trim=start_frame=${start}:end_frame=${start + boxes.length}`,
    `crop=${size}:${size}:'${axis('x')}':'${axis('y')}'`,
  ]
}

export function sheetFilter(plan) {
  const { side, representatives } = plan
  const pad = side ** 2 - representatives.length
  const keep = representatives.map(i => `eq(n,${i})`).join('+')
  return [...cropFilters(plan), `select='${keep}',setpts=N/FRAME_RATE/TB`,
    ...(pad ? [`tpad=stop_mode=clone:stop=${pad}`] : []),
    `scale=${Math.floor(1024 / side / 2) * 2}:-2:flags=lanczos`, `tile=${side}x${side}`, 'setsar=1'].join(',')
}

export function compositeFilter({ start, size, boxes, side, cells }, use) {
  check(Array.isArray(use) && use.length === boxes.length && use.every(b => typeof b === 'boolean') && use.some(Boolean), 'Choose at least one repair.')
  const indices = boxes.map((_, i) => i).filter(i => use[i])
  const edge = Math.max(4, Math.round(size * 0.14))
  const alpha = `255*clip(min(min(X,W-1-X),min(Y,H-1-Y))/${edge},0,1)`
  const parts = [`[1:v]scale=${side * size}:${side * size}:flags=lanczos,format=yuva420p,split=${indices.length}` + indices.map(i => `[s${i}]`).join('')]
  let base = '[0:v]'
  for (const i of indices) {
    const { x, y } = boxes[i]
    const cell = cells[i]
    parts.push(`[s${i}]crop=${size}:${size}:${(cell % side) * size}:${Math.floor(cell / side) * size},geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='${alpha}'[p${i}]`)
    parts.push(`${base}[p${i}]overlay=${x}:${y}:enable='eq(n,${start + i})'[v${i}]`)
    base = `[v${i}]`
  }
  return parts.join(';') + `;${base}null[out]`
}

export class FrameRepair {
  constructor(edits, dataDir) {
    this.edits = edits
    this.dir = path.join(dataDir, 'frame-repair')
    this.sessions = new Map()
  }

  async open({ file, from, to }) {
    check(typeof file === 'string' && path.isAbsolute(file) && /\.(mp4|mov|m4v)$/i.test(file) && fs.statSync(file).isFile(), 'Choose a local MP4 or MOV clip.')
    const { stdout } = await exec(this.edits.ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
      'stream=width,height,r_frame_rate,avg_frame_rate,nb_frames,start_time,pix_fmt,sample_aspect_ratio,color_transfer:stream_side_data=rotation', '-of', 'json', file], { windowsHide: true })
    const v = JSON.parse(stdout).streams[0]
    const rate = s => { const [a, b] = s.split('/').map(Number); return a / b }
    const fps = v && rate(v.avg_frame_rate)
    const count = Number(v?.nb_frames)
    check(v && fps >= 1 && fps <= 120 && Math.abs(rate(v.r_frame_rate) - fps) < .001 && Number.isInteger(count) &&
      count / fps <= 180.01 && Math.abs(Number(v.start_time)) < .001 && v.pix_fmt === 'yuv420p' &&
      !['smpte2084', 'arib-std-b67'].includes(v.color_transfer) && !v.side_data_list?.some(s => s.rotation) &&
      (!v.sample_aspect_ratio || v.sample_aspect_ratio === '1:1') && Math.min(v.width, v.height) >= 32 && Math.max(v.width, v.height) <= 4096,
      'Frame repair supports upright, constant-rate, 8-bit SDR clips up to 3 minutes and 4K.')
    const first = Math.max(0, Math.ceil(from * fps - .0001))
    const last = Math.min(count - 1, Math.ceil(to * fps - .0001) - 1)
    check(first <= last, 'No complete frames in this selection.')
    const info = { id: randomUUID(), width: v.width, height: v.height, first, last, fps }
    this.sessions.set(info.id, { ...info, file, mtime: fs.statSync(file).mtimeMs })
    return info
  }

  valid(id) {
    const s = this.sessions.get(id)
    check(s && fs.statSync(s.file).mtimeMs === s.mtime, 'The source changed. Reopen Frame repair.')
    return s
  }

  // A local scan may outlive the dialog. Keep only its progress and candidate ranges.
  scan(id, { mode = 'quick', start, count } = {}, preferred) {
    const s = this.valid(id)
    check(!s.scan?.running, 'A scan is already running.')
    const deep = mode === 'vision'
    let poses
    if (deep) {
      check(s.poses, 'Run the quick scan first.')
      const first = start ?? s.first, last = count == null ? s.last : first + count - 1
      check(Number.isInteger(first) && Number.isInteger(last) && first >= s.first && last <= s.last && last >= first, 'Select a range inside this clip.')
      poses = s.poses.filter(p => p.start <= last && p.start + p.count > first).map(p => {
        const n = Math.max(first, p.start)
        return { start: n, count: Math.min(last + 1, p.start + p.count) - n }
      })
    }
    const controller = new AbortController()
    const state = { running: true, done: 0, total: poses?.length || s.last - s.first + 1, results: [], controller }
    s.scan = state
    const work = deep ? visionScan(this.edits.ffmpeg, s, poses, state, controller.signal, preferred)
      : quickScan(this.edits.ffmpeg, s, state, controller.signal)
    work.then(result => {
      if (controller.signal.aborted) return
      this.valid(id)
      if (!deep) s.poses = result.poses
      s.flagged = [...(s.flagged || []), ...(deep ? result : result.suggestions)]
      state.results = deep ? result : result.suggestions
    }).catch(err => {
      if (!controller.signal.aborted) state.error = err.message
    }).finally(() => { state.running = false })
    return this.progress(id)
  }

  progress(id) {
    const s = this.valid(id)
    if (!s.scan) throw new Error('No active scan.')
    const { running, done, total, results, error, controller, model } = s.scan
    return { running, done, total, error, model, poses: s.poses?.length, matches: results.length,
      stopped: controller.signal.aborted, results: running ? [] : results }
  }

  stop(id) {
    this.sessions.get(id)?.scan?.controller.abort()
  }

  async quote(id, images, localOnly) {
    this.valid(id)
    check(!localOnly, 'Local only is on.')
    const cli = images.studio.higgsfieldPlan?.()
    check(cli, 'Sign in to Higgsfield under Settings → Providers.')
    const credits = await cli.cost(nb3CliPriceParams({ aspect: '1:1' }), NB3_HF)
    check(Number.isFinite(credits) && credits >= 0, 'Higgsfield did not return a valid quote.')
    return credits
  }

  // The price of one Nano Banana 3 redraw on the provider picked (ENGINES), asked before anything is sent:
  // Higgsfield's own free quote in credits, fal.ai's listed price, or the Comfy node's price. refs: the pictures sent
  // (the grid, the clean frame next to it, a reference picture). -> { engine, credits } or { engine, usd, about }
  async quoteFor(id, images, localOnly, engine = 'hf', refs = 1) {
    this.valid(id)
    check(ENGINES[engine]?.paid, 'Pick a Nano Banana 3 provider.')
    if (engine === 'hf') return { engine, credits: await this.quote(id, images, localOnly) }
    check(!localOnly, 'Local only is on.')
    if (engine === 'fal') {
      check(images.studio.falKey?.(), 'Add your fal.ai key under Settings → Providers.')
      const price = falPicturePrice(falFamilyOf('fal-nano-banana-3'), { count: 1, refs, mode: 'edit' })
      check(Number.isFinite(price?.usd) && price.usd >= 0, 'fal.ai did not give a price for Nano Banana 3.')
      return { engine, usd: price.usd, about: !!price.about }
    }
    check(images.studio.partnerKey?.(), 'Add your Comfy.org API key under Settings → Providers → Comfy account.')
    const info = await images.studio.comfy.objectInfo()
    check(info?.[NB3_NODE], 'This ComfyUI has no Nano Banana 3 node yet. Update ComfyUI (the node came on 8 December 2026).')
    return { engine, usd: NB3_COMFY_USD, about: true }
  }

  // The same patch of the clean frame next to the range, as a picture the redraw copies the look from. None when
  // there's no clean frame of the same shot, and never a reason for the grid to fail.
  async neighbour(s, { start, size, boxes }) {
    const count = boxes.length, from = Math.max(s.first, start - 1), to = Math.min(s.last, start + count)
    const wanted = [...new Set([start - 1, start, start + count - 1, start + count])].filter(n => n >= from && n <= to)
    const pick = list => `trim=start_frame=${from}:end_frame=${to + 1},select='${list.map(n => `eq(n,${n - from})`).join('+')}'`
    try {
      const raw = await this.edits.run(['-v', 'error', '-i', s.file, '-an', '-vf', `${pick(wanted)},scale=64:64:flags=area,format=gray`,
        '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1'])
      if (raw.length !== wanted.length * 4096) return null
      const thumbs = Object.fromEntries(wanted.map((n, i) => [n, raw.subarray(i * 4096, (i + 1) * 4096)]))
      const found = neighbourOf({ start, count, first: s.first, last: s.last }, thumbs, s.flagged)
      if (!found) return null
      const { x, y } = boxes[found.side === 'before' ? 0 : count - 1]
      const file = path.join(this.dir, `beside-${randomUUID()}.png`)
      await this.edits.run(['-v', 'error', '-i', s.file, '-vf', `${pick([found.frame])},crop=${size}:${size}:${x}:${y},scale=1024:1024:flags=lanczos,setsar=1`, '-frames:v', '1', file])
      return fs.existsSync(file) ? { ...found, file } : null
    } catch {
      return null
    }
  }

  async prepare(id, request) {
    const s = this.valid(id)
    const plan = layout(s, request)
    check(!s.sending, 'Wait for the current submission.')
    let map = plan.boxes.map((_, i) => i)
    if (request.autoReuse !== false && map.length > 1) {
      const filter = [...cropFilters(plan), 'scale=96:96:flags=area', 'format=rgb24'].join(',')
      const raw = await this.edits.run(['-v', 'error', '-i', s.file, '-an', '-vf', filter, '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1'])
      map = poseMap(raw, plan.boxes)
    }
    plan.representatives = [...new Set(map)]
    plan.cells = map.map(i => plan.representatives.indexOf(i))
    plan.side = Math.ceil(Math.sqrt(plan.representatives.length))
    fs.mkdirSync(this.dir, { recursive: true })
    const file = path.join(this.dir, `grid-${randomUUID()}.png`)
    await this.edits.run(['-v', 'error', '-i', s.file, '-vf', sheetFilter(plan), '-frames:v', '1', file])
    const beside = await this.neighbour(s, plan)
    if (!this.sessions.has(id)) {
      fs.rmSync(file, { force: true })
      if (beside) fs.rmSync(beside.file, { force: true })
      throw new Error('Frame repair closed.')
    }
    check(fs.existsSync(file), 'Could not read all selected frames.')
    this.discard(s)
    s.saved = false
    s.plan = plan
    s.grid = file
    s.beside = beside
    return { grid: file, cells: plan.cells, representatives: plan.representatives, neighbour: beside }
  }

  // Previews that were never sent. Sent ones belong to the saved picture set.
  discard(s) {
    if (s.saved) return
    for (const file of [s.grid, s.beside?.file]) if (file) fs.rmSync(file, { force: true })
  }

  close(id) {
    const s = this.sessions.get(id)
    this.stop(id)
    this.sessions.delete(id)
    if (s && !s.sending) this.discard(s)
  }

  async redraw(id, { grid, prompt, reference, neighbour = true, paid, credits, engine: picked, usd }, images, localOnly) {
    const engine = picked || (paid ? 'hf' : 'codex')
    check(ENGINES[engine], 'Pick who redraws the grid.')
    const s = this.valid(id)
    check(s.grid && grid === s.grid, 'Prepare the grid again.')
    check(!localOnly, 'Local only is on. Load a completed grid from disk.')
    check(!s.sending, 'A redraw is already starting.')
    check(typeof prompt === 'string' && prompt.trim(), 'Describe what to fix.')
    check(engine !== 'hf' || (Number.isFinite(credits) && credits >= 0), 'Confirm the Higgsfield quote.')
    check(!['fal', 'comfy'].includes(engine) || (Number.isFinite(usd) && usd >= 0), 'Confirm the price first.')
    // picture two is the same patch of the clean frame next to the damage; a person's own reference comes after it
    const beside = neighbour ? s.beside : null
    const look = [
      beside && `Picture two is the same area of this video in the undamaged frame just ${beside.side} ${s.plan.boxes.length === 1 ? 'it' : 'these frames'}. Match its design, colours, materials, lighting and sharpness exactly, but keep the position, angle and motion blur of picture one.`,
      reference && `Use picture ${beside ? 'three' : 'two'} for appearance only.`
    ].filter(Boolean).join(' ')
    const side = s.plan.side
    const spare = side * side - s.plan.representatives.length
    const padding = spare ? `The last ${spare} cells are padding. Leave those duplicates in place. ` : ''
    const instruction = side === 1
      ? `Repair this single video crop. Keep the exact framing, identity, lighting, pose, and background. ${look} Change only this detail: ${prompt.trim()}`
      : `Edit this square ${side} by ${side} contact sheet of sequential video crops in reading order. Return one square image. Preserve the exact cell boundaries, crop positions, action, expression changes, lighting and occlusions of each distinct frame. No gutters, borders, lettering or new frames. Keep identity consistent. ${padding}${look} Change only this detail in each cell: ${prompt.trim()}`
    s.sending = true
    try {
      const spend = engine === 'hf' ? { provider: 'higgsfield-plan', approvedCredits: credits } : ENGINES[engine].paid ? { approvedUsd: usd } : null
      const rec = await images.create({ model: ENGINES[engine].model, mode: 'edit', count: 1, aspect: '1:1',
        prompt: instruction, refs: [grid, beside?.file, reference].filter(Boolean), name: `Frame repair ${s.plan.start + 1}–${s.plan.start + s.plan.boxes.length}`,
        ...(spend ? { spend } : {}) })
      s.saved = true
      return rec
    } finally {
      s.sending = false
    }
  }

  async apply(id, { grid, picture, use }) {
    const s = this.valid(id)
    check(s.plan && s.grid === grid, 'Prepare this frame range again.')
    check(typeof picture === 'string' && path.isAbsolute(picture) && /\.(png|jpe?g|webp)$/i.test(picture) && fs.statSync(picture).isFile(), 'Choose a redraw image.')
    const img = await probe(this.edits.ffprobe, picture)
    check(img.width >= s.plan.side * 32 && img.width === img.height, 'The redraw must be square. Check the grid and try again.')
    const graph = compositeFilter(s.plan, use)
    const out = path.join(this.dir, `repair-${randomUUID()}.mp4`)
    try {
      await this.edits.run(['-v', 'error', '-i', s.file, '-i', picture, '-filter_complex', graph, '-map', '[out]', '-map', '0:a?',
        '-map_metadata', '-1', '-c:v', 'libx264', '-crf', '15', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', out])
      this.valid(id)
      return await this.edits.addMedia(out, { type: 'frame-repair', from: s.file, start: s.plan.start, cells: s.plan.cells, use })
    } catch (err) {
      fs.rmSync(out, { force: true })
      throw err
    }
  }
}
