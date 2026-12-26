// Local AI's chat loop (src/service/localchat.js) with a stand-in Ollama and stand-in IV Studio tools.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { GPU_TOOLS, LOCAL_TOOLS, argsOf, localTurn, openaiMessages, openrouterAsk, OPENROUTER_PROMPT, readHistory, shorten, toolResult, trimHistory } from '../src/service/localchat.js'

let n = 0
const ok = async (name, fn) => (await fn(), n++, console.log(`ok ${name}`))
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivlocal-'))

// a stand-in MCP client: three tools, one outside Local AI's list
const calls = []
const connect = async () => ({
  listTools: async () => ({ tools: [{ name: 'list_characters', description: 'Characters.', inputSchema: { type: 'object', properties: {} } }, { name: 'make_shot', description: 'Render.', inputSchema: { type: 'object', properties: { prompt: { type: 'string' } } } }, { name: 'delete_project', description: 'Delete.', inputSchema: { type: 'object' } }] }),
  callTool: async ({ name, arguments: a }) => (calls.push([name, a]), name === 'make_shot' ? { content: [{ type: 'text', text: '{"jobId":"j1"}' }] } : { content: [{ type: 'text', text: '[{"name":"Tess"}]' }] }),
  close: async () => {}
})
// a stand-in Ollama: answers from a script, records what it was sent
const sent = []
const ollama = (script) => async (url, init) => {
  const body = JSON.parse(init.body)
  sent.push({ url, body })
  if (url.endsWith('/api/generate')) return { ok: true, json: async () => ({}) }
  const next = script.shift()
  return { ok: true, json: async () => next }
}
const run = async (script, text = 'Which characters do I have?') => {
  const events = []
  const t = localTurn({ server: null, dir, system: 'SYSTEM', text, model: 'test-model', connect, fetchFn: ollama(script), emit: (e) => events.push(e) })
  return { r: await t.done, events }
}

await ok('only the everyday tools are offered', async () => {
  sent.length = 0
  await run([{ message: { content: 'Hi.' }, prompt_eval_count: 900, eval_count: 5 }], 'Hi')
  const names = sent[0].body.tools.map((t) => t.function.name)
  assert.deepEqual(names, ['list_characters', 'make_shot'])
  assert.equal(sent[0].body.messages[0].content, 'SYSTEM')
  assert.ok(LOCAL_TOOLS.includes('show_in_app') && !LOCAL_TOOLS.includes('delete_project'))
})
await ok('a tool call runs, its result goes back, and the answer ends the turn', async () => {
  sent.length = 0
  calls.length = 0
  const { r, events } = await run([{ message: { content: '', tool_calls: [{ function: { name: 'list_characters', arguments: {} } }] }, prompt_eval_count: 1000 }, { message: { content: 'You have Tess.' }, prompt_eval_count: 1100, eval_count: 6 }])
  assert.equal(r.ok, true)
  assert.deepEqual(calls, [['list_characters', {}]])
  assert.equal(sent[1].body.messages.at(-1).role, 'tool')
  assert.match(sent[1].body.messages.at(-1).content, /Tess/)
  assert.ok(events.some((e) => e.type === 'step' && e.tool === 'list_characters'))
  assert.deepEqual(events.find((e) => e.type === 'end'), { type: 'end', ok: true, text: 'You have Tess.' })
  assert.ok(events.some((e) => e.type === 'usage' && e.turn))
})
await ok('a render moves the model off the graphics card first', async () => {
  sent.length = 0
  await run([{ message: { content: '', tool_calls: [{ function: { name: 'make_shot', arguments: '{"idea":"a fox"}' } }] } }], 'Make a fox')
  assert.ok(GPU_TOOLS.has('make_shot'))
  assert.ok(sent[1].url.endsWith('/api/generate'), 'unloads before the render')
  assert.equal(sent.length, 2, 'no answer from the model while the render has the card')
})
await ok('once a render starts, the turn ends in IV Studio’s words', async () => {
  const { r, events } = await run([{ message: { content: '', tool_calls: [{ function: { name: 'make_shot', arguments: { idea: 'a fox' } } }] } }], 'Make a fox')
  assert.equal(r.ok, true)
  assert.match(events.find((e) => e.type === 'end').text, /started the previews/)
  assert.equal(readHistory(dir).at(-1).role, 'assistant')
})
await ok('a tool outside the list is refused, not run', async () => {
  calls.length = 0
  const { events } = await run([{ message: { content: '', tool_calls: [{ function: { name: 'delete_project', arguments: {} } }] } }, { message: { content: 'I can’t do that here.' } }], 'Delete it')
  assert.deepEqual(calls, [])
  assert.ok(events.some((e) => e.type === 'stepError'))
})
await ok('the conversation is kept between messages', async () => {
  const h = readHistory(dir)
  assert.ok(h.some((m) => m.role === 'user' && m.content === 'Which characters do I have?'))
  assert.equal(h.at(-1).role, 'assistant')
})
await ok('the step limit stops a loop', async () => {
  const loop = Array.from({ length: 6 }, () => ({ message: { content: '', tool_calls: [{ function: { name: 'list_characters', arguments: {} } }] } }))
  const t = localTurn({ server: null, dir, system: 'S', text: 'x', connect, fetchFn: ollama(loop), maxSteps: 3 })
  const r = await t.done
  assert.equal(r.ok, false)
  assert.match(r.error, /3 steps/)
})
await ok('helpers', async () => {
  assert.deepEqual(argsOf({ function: { arguments: '{"a":1}' } }), { a: 1 })
  assert.deepEqual(argsOf({ function: { arguments: 'nope' } }), {})
  const big = toolResult({ content: [{ type: 'text', text: 'x'.repeat(9000) }] })
  assert.ok(big.text.length < 6200)
  assert.equal(toolResult({ isError: true, content: [{ type: 'text', text: 'bad' }] }).error, true)
  const t = trimHistory([{ role: 'tool', content: 'orphan' }, { role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }])
  assert.equal(t[0].role, 'user')
})
await ok('a long list keeps every entry and loses only detail', async () => {
  const cast = ['Tess', 'Theo', 'Mara'].map((name, i) => ({ id: `c${i}`, name, look: 'x'.repeat(4000), models: { h3: { file: 'y'.repeat(900) } }, empty: [] }))
  const out = toolResult({ content: [{ type: 'text', text: JSON.stringify(cast, null, 2) }] }).text
  assert.ok(out.length <= 6000)
  assert.deepEqual(JSON.parse(out).map((c) => c.name), ['Tess', 'Theo', 'Mara'])
  assert.equal(shorten('short'), 'short')
  assert.equal(shorten('not json '.repeat(2000)), null)
})
// OpenRouter: the same loop on the person's own key
const orDir = path.join(dir, 'or')
const orRun = async (script, { model = 'a/big', text = 'Who is there?', see = false } = {}) => {
  const asked = []
  const events = []
  const fetchFn = async (url, init) => {
    asked.push({ url, headers: init.headers, body: JSON.parse(init.body) })
    const next = script.shift()
    return { ok: (next.status || 200) < 400, status: next.status || 200, text: async () => JSON.stringify(next.body) }
  }
  const t = localTurn({ server: null, dir: orDir, system: 'S', text, model, cloud: { key: 'KEY', see, window: 100000 }, connect, fetchFn, emit: (e) => events.push(e) })
  return { r: await t.done, events, asked }
}
const call = (name, args = '{}') => ({ id: 'tc1', type: 'function', function: { name, arguments: args } })
await ok('openrouter: a tool call goes round with its id and the model’s own reasoning, and the cost adds up', async () => {
  const { r, events, asked } = await orRun([
    { body: { choices: [{ message: { content: null, tool_calls: [call('list_characters')], reasoning_details: [{ type: 'x', data: 'sig' }] } }], usage: { prompt_tokens: 100, completion_tokens: 5, cost: 0.0004 } } },
    { body: { choices: [{ message: { content: 'Tess.' } }], usage: { prompt_tokens: 150, completion_tokens: 3, cost: 0.0002, prompt_tokens_details: { cached_tokens: 90 } } } }
  ])
  assert.equal(r.ok, true, r.error)
  assert.equal(r.session, 'openrouter')
  assert.match(asked[0].url, /^https:\/\/openrouter\.ai\/api\/v1\/chat\/completions$/)
  assert.equal(asked[0].headers.authorization, 'Bearer KEY')
  assert.deepEqual(asked[0].body.tools.map((t) => t.function.name), ['list_characters', 'make_shot'])
  const [asst, tool] = asked[1].body.messages.slice(-2)
  assert.equal(asst.tool_calls[0].id, 'tc1')
  assert.deepEqual(asst.reasoning_details, [{ type: 'x', data: 'sig' }])
  assert.equal(tool.tool_call_id, 'tc1')
  const turn = events.filter((e) => e.type === 'usage' && e.turn)
  assert.equal(turn.length, 1)
  assert.ok(Math.abs(turn[0].turn.apiUsd - 0.0006) < 1e-9 && turn[0].turn.cached === 90)
  assert.equal(events.find((e) => e.type === 'end').text, 'Tess.')
})
await ok('openrouter: a render doesn’t end the turn, and nothing touches Ollama', async () => {
  const { r, asked } = await orRun([{ body: { choices: [{ message: { tool_calls: [call('make_shot', '{"idea":"a fox"}')] } }] } }, { body: { choices: [{ message: { content: 'On its way.' } }] } }], { model: 'b/other' })
  assert.equal(r.ok, true, r.error)
  assert.ok(asked.every((a) => a.url.includes('openrouter.ai')))
  // another model's private reasoning isn't sent to this one
  assert.ok(!JSON.stringify(asked[0].body.messages).includes('sig'))
})
await ok('openrouter: problems in plain words, and what was spent before one still counts', async () => {
  const say = async (status, error) => (await orRun([{ status, body: { error } }])).r.error
  assert.match(await say(401, { code: 401, message: 'No auth' }), /refused your key/)
  assert.match(await say(402, { code: 402, message: 'x' }), /credits have run out/)
  assert.match(await say(404, { code: 404, message: 'No endpoints found that support tool use' }), /can't use IV Studio's tools/)
  assert.match((await orRun([], { model: '' })).r.error, /Pick an OpenRouter model/)
  const late = await orRun([{ body: { choices: [{ message: { tool_calls: [call('list_characters')] } }], usage: { cost: 0.01 } } }, { status: 500, body: { error: { message: 'down' } } }])
  assert.equal(late.r.ok, false)
  assert.equal(late.events.filter((e) => e.type === 'usage' && e.turn).at(-1).turn.apiUsd, 0.01)
  assert.ok(!JSON.stringify(late.events).includes('KEY') && !late.r.error.includes('KEY'))
})
await ok('openrouter: pictures only for a model that sees, and its own words', async () => {
  const h = [{ role: 'user', content: 'look' }, { role: 'user', content: '(The picture from grab_frame.)', images: ['AAAA'], fromTool: true }]
  assert.equal(openaiMessages('S', h, { see: true }).at(-1).content[1].type, 'image_url')
  assert.equal(openaiMessages('S', h, { see: false }).length, 2)
  assert.ok(!/small model|Local AI, the/.test(OPENROUTER_PROMPT) && /OpenRouter/.test(OPENROUTER_PROMPT))
  assert.equal(typeof openrouterAsk, 'function')
})
fs.rmSync(dir, { recursive: true, force: true })
console.log(`localchat: ${n}/${n} passed`)
