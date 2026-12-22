// The main process's side of Find LoRAs with AI (service/lorafinder.js): which writer helps, Local only, and the
// searches it may use. index.js calls loraFinderHandlers(...) once, next to the LoRAs page's own handlers.
// IV_STUDIO_TEST_LORAFIND: a JSON file of stand-in results ({ yours, civitai, hf, recommended }) for window checks,
// so a check never calls Civitai or Hugging Face.
import fs from 'node:fs'
import { askWriter } from '../service/filmcraft'
import { findLoras, chooseWriter, searchHuggingFace } from '../service/lorafinder'
import { hermesIsLocal, writerGoesOnline } from '../service/localonly'
import { ollamaIsLocal, ollamaStatus, DEFAULT_LOCAL_MODEL } from '../service/prompter'

const WRITER_NAMES = { local: 'Your local writer', openai: 'Your OpenAI-compatible writer', openrouter: 'OpenRouter', claude: 'Claude Code', codex: 'Codex', hermes: 'Hermes', contextir: 'Context IR' }

export function loraFinderHandlers({ handle, send, civitai, settings, writerOf, localOnly, incognito, gpuBusy, recommended }) {
  const standIn = () => {
    const f = process.env.IV_STUDIO_TEST_LORAFIND
    if (!f) return null
    try {
      return JSON.parse(fs.readFileSync(f, 'utf8'))
    } catch {
      return null
    }
  }
  // the local writer, when one is ready on this PC: Ollama here with the chosen model (Local only's stand-in)
  async function localWriterHere(s) {
    if (['openai', 'openrouter'].includes(s.promptEngine)) return null
    if (!ollamaIsLocal()) return null
    const st = await ollamaStatus().catch(() => null)
    const model = s.ollamaModel || DEFAULT_LOCAL_MODEL
    return st?.running && st.models.some((m) => m.name === model) ? { engine: 'local', model } : null
  }
  function describe() {
    const s = settings()
    const engine = s.promptEngine || 'local'
    const online = writerGoesOnline(engine, s, { hermesLocal: engine === 'hermes' ? hermesIsLocal() : false })
    return { engine, writer: WRITER_NAMES[engine] || 'Your prompt writer', online, localOnly: !!localOnly(), incognito: !!incognito, hasKey: !!s.civitaiKey, mature: !!s.civitaiMature, standIn: !!process.env.IV_STUDIO_TEST_LORAFIND }
  }
  handle('lorafind:status', () => describe())
  // req: { request, context, family, runId, useLocal }. useLocal: the person said yes to the local writer instead
  // of Context IR. Returns findLoras' answer, or { ask: 'contextir', message } before anything is called.
  handle('lorafind:find', async (req = {}) => {
    const s = settings()
    const d = describe()
    const lo = d.localOnly
    const needLocal = lo && d.online
    const localWriter = d.engine === 'contextir' || needLocal ? await localWriterHere(s) : null
    const pick = chooseWriter({ engine: d.engine, writer: writerOf(s), online: d.online, localOnly: lo, contextIrOk: !!req.useLocal, localWriter: d.engine === 'contextir' && !lo ? writerOf({ ...s, promptEngine: 'local' }) : localWriter, writerName: d.writer })
    if (pick.ask) return { ask: pick.ask, message: pick.message }
    const writer = pick.writer
    const cpu = writer?.engine === 'local' ? await gpuBusy() : false
    const ask = writer ? ({ system, user, schema, timeoutMs }) => askWriter(writer, { system, user, schema, cpu, temperature: 0.3, timeoutMs, maxTokens: 1500 }) : null
    const fake = standIn()
    const step = (st) => send('lorafind:progress', { runId: req.runId || null, ...st })
    return findLoras({
      request: req.request,
      context: req.context,
      family: req.family || 'h3',
      ask,
      writerLabel: writer && pick.note ? 'Your local writer' : d.writer,
      notes: pick.note ? [pick.note] : [],
      localOnly: lo,
      yours: fake ? () => fake.yours || [] : () => civitai.yours(),
      searchCivitai: fake ? async () => ({ items: fake.civitai || [] }) : (o) => civitai.search(o),
      searchHf: (o) => searchHuggingFace({ ...o, mature: !!s.civitaiMature, ...(fake ? { fetchFn: async () => ({ ok: true, json: async () => fake.hf || [] }) } : {}) }),
      recommended: fake ? () => fake.recommended || { list: [], onDisk: {} } : recommended,
      onStep: step
    })
  })
}
