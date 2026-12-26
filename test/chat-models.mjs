// The chat's model picker (src/service/chatmodels.js): the models and options each agent lists, what a pick saves, and
// the launch arguments Claude Code and Codex get for the chosen effort and speed (src/service/agentrun.js).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chatChoice, chatModelGroups, choicePatch, codexChatModels, CLAUDE_EFFORTS, CODEX_DEFAULT_EFFORT } from '../src/service/chatmodels.js'
import { claudeArgs, codexChatArgs } from '../src/service/agentrun.js'
import { codexModelsAt, readHermesModels, refreshCodexModels, saveHermesModels } from '../src/service/chatmodels.js'
import { hermesModels } from '../src/service/hermesacp.js'
import { chatModelsOf, modelsOf } from '../src/service/openrouter.js'

let failed = 0
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && extra ? ` -> ${extra}` : ''}`)
  if (!ok) failed++
}

// a stand-in Codex home with a models cache like the real one
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-chatmodels-'))
const codex = path.join(home, '.codex')
fs.mkdirSync(codex)
fs.writeFileSync(path.join(codex, 'config.toml'), 'model = "gpt-a"\n')
fs.writeFileSync(
  path.join(codex, 'models_cache.json'),
  JSON.stringify({
    models: [
      {
        slug: 'gpt-a',
        display_name: 'GPT A',
        default_reasoning_level: 'medium',
        supported_reasoning_levels: [{ effort: 'low', description: 'Fast' }, { effort: 'medium' }, { effort: 'high' }, { effort: 'ultra' }, { effort: 'persistent', description: 'Hours' }],
        service_tiers: [{ id: 'priority', name: 'Fast', description: '2x speed, increased usage' }]
      },
      { slug: 'gpt-b', display_name: 'GPT B', supported_reasoning_levels: ['low', 'max'], service_tiers: [{ id: 'priority', name: 'Fast' }, { id: 'ultrafast', name: 'Ultrafast' }] },
      { slug: 'gpt-old', visibility: 'hide', supported_reasoning_levels: ['low'] }
    ]
  })
)
const env = {}

// Codex's list, from its cache
const models = codexChatModels(env, home)
check('codex: hidden models left out', models.map((m) => m.id).join() === 'gpt-a,gpt-b', models.map((m) => m.id).join())
const a = models.find((m) => m.id === 'gpt-a')
check('codex: efforts named, "persistent" left out (a chat turn stops at 45 min)', a.efforts.map((e) => e.name).join() === 'Low,Medium,High,Ultra', a.efforts.map((e) => e.name).join())
check('codex: effort descriptions kept', a.efforts[0].about === 'Fast')
check('codex: default effort kept', a.defaultEffort === 'medium')
check('codex: one speed (Fast) for gpt-a', a.speeds.length === 1 && a.speeds[0].id === 'priority' && a.speeds[0].name === 'Fast')
check('codex: two speeds for gpt-b', models[1].speeds.map((s) => s.id).join() === 'priority,ultrafast')
check('codex: plain-string efforts work too', models[1].efforts.map((e) => e.id).join() === 'low,max')
check('codex: no cache gives no models', codexChatModels({}, fs.mkdtempSync(path.join(os.tmpdir(), 'iv-none-'))).length === 0)

// the groups, only for agents on this PC
const groups = chatModelGroups({ installed: { claude: true, codex: true, hermes: true, local: true }, ollamaModels: ['qwen3:8b'], env, home })
check('groups: in order Claude, ChatGPT, Hermes, Local AI', groups.map((g) => g.engine).join() === 'claude,codex,hermes,local')
check('groups: none for agents not on this PC', chatModelGroups({ installed: { codex: true }, env, home }).map((g) => g.engine).join() === 'codex')
const claude = groups[0]
check('claude: default first, then each model', claude.models[0].id === '' && claude.models.length > 2)
check('claude: every model takes low to max', claude.models.every((m) => m.efforts.map((e) => e.id).join() === CLAUDE_EFFORTS.join()))
check('claude: the newest Opus comes first after the default', claude.models[1].id === 'claude-opus-5-6' && claude.models[1].name === 'Opus 5.6')
check('claude: no speeds', claude.models.every((m) => m.speeds.length === 0))
check('codex group: its default names the configured model', /gpt-a/.test(groups[1].models[0].name))
check('codex group: its default takes that model’s options', groups[1].models[0].speeds.length === 1)
check('hermes: only its default until Hermes has listed its models', groups[2].models.length === 1 && groups[2].models[0].id === '' && !groups[2].models[0].efforts.length)
check('local: the writer’s model, then each Ollama model', groups[3].models.map((m) => m.id).join() === ',qwen3:8b')
check('no Gemini anywhere', !JSON.stringify(groups).toLowerCase().includes('gemini'))

// what each agent runs on now
check('choice: Claude falls back to the writer’s model, its own effort', JSON.stringify(chatChoice({ claudeModel: 'claude-sonnet-5-5' }, 'claude')) === JSON.stringify({ model: 'claude-sonnet-5-5', effort: '', speed: '' }))
check('choice: Codex runs at medium unless picked', chatChoice({}, 'codex').effort === CODEX_DEFAULT_EFFORT)
check('choice: the chat’s own pick wins over the writer’s', chatChoice({ codexModel: 'gpt-b', chatModels: { codex: { model: 'gpt-a', effort: 'high', speed: 'priority' } } }, 'codex').model === 'gpt-a')
check('choice: a chat pick of the default stays the default', chatChoice({ claudeModel: 'claude-sonnet-5-5', chatModels: { claude: { model: '', effort: 'max' } } }, 'claude').model === '')
check('choice: Local AI is its own setting', chatChoice({ localChatModel: 'qwen3:8b' }, 'local').model === 'qwen3:8b')

// a pick, checked against what the model takes
const p1 = choicePatch({}, { engine: 'codex', model: 'gpt-a', effort: 'ultra', speed: 'priority' }, groups)
check('pick: a Codex model, effort and Fast saved', JSON.stringify(p1) === JSON.stringify({ chatModels: { codex: { model: 'gpt-a', effort: 'ultra', speed: 'priority' } } }), JSON.stringify(p1))
const p2 = choicePatch({ chatModels: { codex: { model: 'gpt-a', effort: 'high', speed: '' } } }, { engine: 'claude', model: 'claude-opus-5-5', effort: 'xhigh' }, groups)
check('pick: Claude saved beside the Codex pick', p2.chatModels.codex.effort === 'high' && p2.chatModels.claude.effort === 'xhigh')
check('pick: Claude has no speed saved', !('speed' in p2.chatModels.claude))
check('pick: the writer’s own settings untouched', !('claudeModel' in p2) && !('codexModel' in p2))
check('pick: Local AI saves its model', choicePatch({}, { engine: 'local', model: 'qwen3:8b' }, groups).localChatModel === 'qwen3:8b')
check('pick: Hermes’s default saved for the chat only', JSON.stringify(choicePatch({}, { engine: 'hermes', model: '' }, groups)) === '{"chatModels":{"hermes":{"model":""}}}')
const throws = (fn) => {
  try {
    fn()
    return false
  } catch {
    return true
  }
}
check('pick: an effort the model lacks is refused', throws(() => choicePatch({}, { engine: 'codex', model: 'gpt-b', effort: 'medium' }, groups)))
check('pick: a speed the model lacks is refused', throws(() => choicePatch({}, { engine: 'claude', model: '', speed: 'priority' }, groups)))
check('pick: a model that isn’t listed is refused', throws(() => choicePatch({}, { engine: 'codex', model: 'gpt-zzz' }, groups)))
check('pick: an agent not on this PC is refused', throws(() => choicePatch({}, { engine: 'claude', model: '' }, groups.slice(1))))

// Hermes: every model of every provider set up in it, kept between starts
const listed = hermesModels({ options: [{ value: 'anthropic:claude-x', name: 'Anthropic · claude-x' }, { value: 'custom:venice:glm-5', name: 'glm-5' }, { value: 'openrouter:a/b:free', name: 'OpenRouter · a/b:free' }] })
check('hermes: provider and model told apart', JSON.stringify(listed.map((m) => [m.by, m.name])) === '[["Anthropic","claude-x"],["Venice","glm-5"],["OpenRouter","a/b:free"]]', JSON.stringify(listed))
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-hlist-'))
check('hermes: nothing kept yet', readHermesModels(data) === null)
saveHermesModels(data, { current: 'custom:venice:glm-5', models: listed }, 5)
check('hermes: the list and its default are kept', readHermesModels(data).models.length === 3 && readHermesModels(data).at === 5)
saveHermesModels(data, { models: listed.slice(0, 2) }, 9)
check('hermes: a later list without a default keeps the one known', readHermesModels(data).current === 'custom:venice:glm-5' && readHermesModels(data).models.length === 2)
saveHermesModels(data, { models: [] })
check('hermes: an empty answer never wipes the list', readHermesModels(data).models.length === 2)
// OpenRouter: only models that take tools and answer now, newest first, with their price
const or = chatModelsOf(modelsOf([
  { id: 'a/old', name: 'A: Old', created: 1, supported_parameters: ['tools'], pricing: { prompt: '0.000001', completion: '0.000002' } },
  { id: 'a/new', name: 'A: New', created: 9, supported_parameters: ['tools'], pricing: { prompt: '0', completion: '0' } },
  { id: 'a/new:batch', name: 'A: New (batch)', created: 9, supported_parameters: ['tools'], pricing: {} },
  { id: 'a/words', name: 'A: Words only', created: 9, supported_parameters: [], pricing: {} }
]))
check('openrouter: tools only, no batch ones, newest first', or.map((m) => m.id).join() === 'a/new,a/old', or.map((m) => m.id).join())
const more = chatModelGroups({ installed: { hermes: true, local: true }, ollamaModels: [{ name: 'llama3', tools: false }, { name: 'qwen3', tools: true }], hermes: readHermesModels(data), openrouter: { hasKey: true, models: or }, env, home })
check('hermes: its default is named, then its models', more[0].models.map((m) => m.id).join() === ',anthropic:claude-x,custom:venice:glm-5' && /glm-5/.test(more[0].models[0].name))
check('local: a model without tools is shown but off', !!more[1].models.find((m) => m.id === 'llama3').off && !more[1].models.find((m) => m.id === 'qwen3').off)
check('openrouter: maker, name and price', JSON.stringify([more[2].models[1].by, more[2].models[1].name, more[2].models[0].price]) === '["A","Old","Free"]' && more[2].models[1].price === '$1 / $2', JSON.stringify(more[2].models))
check('openrouter: without a key it only asks for one', JSON.stringify(chatModelGroups({ openrouter: { hasKey: false, models: or }, env, home })) === '[{"engine":"openrouter","needsKey":true,"models":[]}]')
check('pick: a Hermes model', choicePatch({}, { engine: 'hermes', model: 'anthropic:claude-x' }, more).chatModels.hermes.model === 'anthropic:claude-x')
check('pick: an OpenRouter model', chatChoice(choicePatch({}, { engine: 'openrouter', model: 'a/old' }, more), 'openrouter').model === 'a/old')
check('pick: a model without tools is refused', throws(() => choicePatch({}, { engine: 'local', model: 'llama3' }, more)))
check('choice: OpenRouter starts on the writer’s model', chatChoice({ openrouterModel: 'a/new' }, 'openrouter').model === 'a/new')
// Codex asked for its list again, with a stand-in app server that writes the cache as the real one does
const server = path.join(data, 'codex-server.mjs')
fs.writeFileSync(server, `import fs from 'node:fs'
let b = ''
process.stdin.on('data', (d) => { b += d; let i; while ((i = b.indexOf('\\n')) >= 0) { const m = JSON.parse(b.slice(0, i)); b = b.slice(i + 1)
  if (m.method === 'initialize') console.log(JSON.stringify({ id: m.id, result: {} }))
  if (m.method === 'model/list') { fs.writeFileSync(${JSON.stringify(path.join(data, 'asked'))}, 'yes'); console.log(JSON.stringify({ id: m.id, result: { data: [] } })) } } })
process.stdin.on('end', () => process.exit())`)
const { spawn } = await import('node:child_process')
check('codex: its app server is asked for the list', (await refreshCodexModels('codex', { spawnFn: (_e, args, o) => spawn(process.execPath, [server, ...args], { ...o, shell: false }) })) === true && fs.existsSync(path.join(data, 'asked')))
check('codex: a Codex that isn’t there just says no', (await refreshCodexModels(path.join(data, 'none.exe'))) === false)
check('codex: when the list was written', codexModelsAt(env, home) > 0 && codexModelsAt(env, data) === 0)

// the launch arguments
const cl = claudeArgs({ mcpConfigFile: 'm.json', promptFile: 'p.txt', model: 'claude-opus-5-5', effort: 'max' })
check('claude: --effort passed', cl.join(' ').includes('--effort max'))
check('claude: no --effort for its default', !claudeArgs({ mcpConfigFile: 'm.json', promptFile: 'p.txt' }).includes('--effort'))
const mcp = { command: 'node', args: ['mcp.js'], env: {} }
const cx = codexChatArgs({ mcp, model: 'gpt-a', effort: 'ultra', speed: 'priority' })
check('codex: the chosen effort', cx.includes('model_reasoning_effort="ultra"'), cx.join(' '))
check('codex: Fast as its service tier', cx.includes('service_tier="priority"'))
const cd = codexChatArgs({ mcp })
check('codex: medium and standard speed by default', cd.includes('model_reasoning_effort="medium"') && !cd.some((x) => x.startsWith('service_tier')))
const bad = codexChatArgs({ mcp, effort: 'x" y', speed: 'a"b' })
check('codex: odd values never reach the command line', bad.includes('model_reasoning_effort="medium"') && !bad.some((x) => x.startsWith('service_tier')))

fs.rmSync(home, { recursive: true, force: true })
console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
