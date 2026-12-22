// H3 edit: swap a person in a video with MiniMax H3 itself, the way Seed Hunter v3.5's "video editing / V2V" template
// does it (its guide, 21:32): the source video goes in as <Video 1>, the new person as <Picture 1>, and a prompt says
// to keep the video exactly and change only that person's look. It runs as an ordinary reference shot, so the takes
// are hunted, picked and finished like any other (2 MP pass, deroping, DLSS 5 or SeedVR2), with no Viggle and no LoRA.
// The prompt follows H3's full-reference form (the minimax-video-character-replacer rules): six sections, <Video 1>
// fully_preserved, <Subject 1> attribute_transfer, the video's own sound reused.
// What makes it work (real test on his 4090, 2026-12-17): a prompt that only says "replace the main person" gave back
// the source unchanged in 3 takes of 3; one that describes the new person's look in words, who is replaced by their
// look, the shot, and what happens second by second swapped the person in 3 of 3 with every move kept. So the details
// (look, replaced, clothes, setting, beats, ending) come from the person's writer looking at the picture and frames of
// the video (swapread.js), and the person can change them before the shot is set up.
// Plain data and words only: Replace (the window) builds the shot with it, and test/h3swap.mjs checks it.

export const SWAP_MAX_SECONDS = 15
export const SWAP_MIN_SECONDS = 2

export const clean = (s, max = 200) =>
  String(s || '')
    .replace(/\s*[\u2013\u2014]\s*/g, ', ')
    .replace(/[<>{}[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.;,\s]+$/, '')
    .slice(0, max)

// H3's shapes (plan.js ASPECTS), as width / height
const SHAPES = [
  ['16:9', 16 / 9],
  ['9:16', 9 / 16],
  ['1:1', 1],
  ['4:3', 4 / 3],
  ['3:4', 3 / 4],
  ['3:2', 3 / 2],
  ['2:3', 2 / 3],
  ['21:9', 21 / 9]
]
// the shape nearest the video's own, so H3 keeps its framing (compared on a log scale: 16:9 and 9:16 are as far from 1:1)
export function swapAspect(width, height) {
  if (!(width > 0 && height > 0)) return '16:9'
  const r = Math.log(width / height)
  return SHAPES.reduce((best, s) => (Math.abs(Math.log(s[1]) - r) < Math.abs(Math.log(best[1]) - r) ? s : best))[0]
}
// the shot is as long as the video, in Create's half-second steps, 2 to 15 s (H3's most)
export function swapSeconds(duration) {
  const d = Number(duration)
  if (!(d > 0)) return 5
  return Math.min(SWAP_MAX_SECONDS, Math.max(SWAP_MIN_SECONDS, Math.floor(d * 2) / 2))
}

const when = (t) => {
  const s = Math.round(Number(t) * 2) / 2
  return `${s} ${s === 1 ? 'second' : 'seconds'}`
}
// "1 s: raises the left wrist" lines (the window's What happens box) <-> [{ seconds, action }]
export function parseBeats(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((line) => line.match(/^\s*(\d+(?:\.\d+)?)\s*s(?:ec(?:onds?)?)?\s*[:.)-]?\s*(.+)$/i))
    .filter(Boolean)
    .map((m) => ({ seconds: Number(m[1]), action: clean(m[2], 160) }))
    .filter((b) => b.action)
    .sort((a, b) => a.seconds - b.seconds)
}
export const beatsText = (beats = []) => beats.map((b) => `${Math.round(Number(b.seconds) * 2) / 2} s: ${clean(b.action, 160)}`).join('\n')

// Whether the details are enough for H3 to make the swap (the real test: the generic prompt changed nothing)
export function swapReady(d = {}) {
  const missing = []
  if (!clean(d.look)) missing.push('their look')
  if (!clean(d.replaced || d.who)) missing.push('who they replace')
  if (!(d.beats || []).some((b) => clean(b.action))) missing.push('what happens')
  return { ready: !missing.length, missing }
}

// The prompt. d: { name, look, lookShort, replaced, clothes, setting, others, beats: [{ seconds, action }], ending,
// keepClothes (default true: only the face, hair, skin and build change; the clothes in the video stay), keepSound }.
// who: the older name for replaced.
export function swapPrompt(d = {}) {
  const name = clean(d.name, 60)
  const look = clean(d.look, 300)
  const short = clean(d.lookShort, 90) || clean(look.split(/[,:;]/)[0], 90) || name || 'the new person'
  const replaced = clean(d.replaced || d.who, 160) || 'the main person'
  const clothes = clean(d.clothes, 160)
  const setting = clean(d.setting, 260)
  const others = clean(d.others, 160)
  const alone = !others || /^(none|no one|nobody|n\/a)$/i.test(others)
  const keepClothes = d.keepClothes !== false && !!clothes
  const keepSound = d.keepSound !== false
  const beats = (d.beats || []).map((b) => ({ seconds: Number(b.seconds) || 0, action: clean(b.action, 160) })).filter((b) => b.action).sort((a, b) => a.seconds - b.seconds)
  const ending = clean(d.ending, 160)
  const changes = keepClothes ? 'face, hair, skin and build' : 'face, hair, skin, build and clothes'

  const who = `<Subject 1>${name ? ` is ${name},` : ' is'} exactly as shown in <Picture 1>${look ? `: ${look}` : ''}.`
  const source = `<Video 1> is the source video of ${replaced}${clothes ? ` in ${clothes}` : ''}${setting ? `, ${setting}` : ''}, and is the video being edited; its framing, camera, setting and every action with its timing are the fixed structure that must be preserved exactly.`
  const rest = alone ? 'the frame holds only <Subject 1>' : `everyone else (${others}) stays exactly as in <Video 1>`
  const summary = `[video editing + reference generation${keepSound ? ' + audio reuse' : ''}] The target video is an edited version of <Video 1> in which only the ${changes} of ${replaced} are replaced by <Subject 1>, ${short}${keepClothes ? `, wearing ${clothes} as in <Video 1>` : ''}; the camera, the setting, the light, every movement and its timing stay exactly as in <Video 1>, and ${rest}.`
  const kept = ['the framing', setting ? 'the setting and its light' : 'the setting', keepClothes ? clothes : '', alone ? '' : others, 'every action and its timing'].filter(Boolean).join(', ')
  const retention = `<Video 1> (${kept}): fully_preserved - every camera position, action, pose, rhythm, the setting and the ending are kept. <Subject 1> (appears throughout [Shot 1]): attribute_transfer - the ${changes} from <Picture 1> replace those of ${replaced}, mapped to the same body position, pose, scale and movement.`
  let shot
  if (beats.length) {
    const [first, ...later] = beats
    shot = `[Shot 1] <Subject 1>, ${short}${keepClothes ? `, in ${clothes}` : ''}, is where ${replaced} is in <Video 1> and ${first.action}.`
    for (const b of later) shot += ` At ${when(b.seconds)}, <Subject 1> ${b.action}.`
  } else {
    shot = `[Shot 1] <Subject 1>, ${short}${keepClothes ? `, in ${clothes}` : ''}, is where ${replaced} is in <Video 1>, at the same size and in the same place, and does exactly what ${replaced} does at every moment from the first frame to the last: every step, pose, gesture, turn of the head and expression on the same beat.`
  }
  shot += ending ? ` <Subject 1> ends ${ending}, in the same place and pose as the final frame of <Video 1>.` : ` It ends on the same pose and the same frame as <Video 1>.`
  const look1 = `The target video is a strict character-only edit of <Video 1>${setting ? `: ${setting}` : ': its light, colour, grain, lens and motion blur, unchanged'}.`
  return [
    `subject_definitions: ${who} ${source}`,
    '',
    `summary: ${summary}`,
    '',
    `retention_analysis: ${retention}`,
    '',
    `detailed_description: ${look1} ${shot}`,
    '',
    `overall_soundscape: ${keepSound ? 'Preserve the complete source soundscape from <Video 1> unchanged: the same voices, words, effects and room sound at the same moments.' : 'The room sound of <Video 1>, and the physical sounds of every action in time with it.'}`,
    '',
    `non_diegetic_music: ${keepSound ? 'Any music in <Video 1>, unchanged.' : 'N/A'}`
  ].join('\n')
}

// ---------- Muse 2 edit (2026-12-18, Matthew: "Muse 2 is really good at replacements ... give them that option and
// replace") ----------
// The same swap on Meta's Muse Video 2 in its "edit a clip" mode (muse.js, on the Higgsfield plan or a fal.ai key, the
// price shown first): the video as @video1, the person as @image1, a plain-English edit in Muse's own form (seedwriter
// MUSE_RULES: references with one job each, beats with their times, sound, then the rules). Muse takes 4 to 30 s
// clips, makes 720p with the clip's sound, one take as long as the clip.
export const MUSE_SWAP_SECONDS = { min: 4, max: 30 }
const MUSE_SHAPES = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9']
export const museSwapSeconds = (duration) => {
  const d = Number(duration)
  if (!(d > 0)) return 5
  return Math.min(MUSE_SWAP_SECONDS.max, Math.max(MUSE_SWAP_SECONDS.min, Math.round(d)))
}
// Muse reads plain words, so a look and who is replaced are enough; the beats help it keep the timing
export function museSwapReady(d = {}) {
  const missing = []
  if (!clean(d.replaced || d.who)) missing.push('who they replace')
  return { ready: !missing.length, missing }
}
export function museSwapPrompt(d = {}) {
  const name = clean(d.name, 60)
  const look = clean(d.look, 300)
  const replaced = clean(d.replaced || d.who, 160) || 'the main person'
  const clothes = clean(d.clothes, 160)
  const setting = clean(d.setting, 260)
  const others = clean(d.others, 160)
  const alone = !others || /^(none|no one|nobody|n\/a)$/i.test(others)
  const keepClothes = d.keepClothes !== false && !!clothes
  const beats = (d.beats || []).map((b) => ({ seconds: Number(b.seconds) || 0, action: clean(b.action, 160) })).filter((b) => b.action).sort((a, b) => a.seconds - b.seconds)
  const ending = clean(d.ending, 160)
  const them = name || 'the person in @image1'
  const lines = [
    `Edit @video1: replace ${replaced} with ${them}.`,
    `@video1 is the clip to edit: keep its camera, framing, cuts, setting${setting ? ` (${setting})` : ''}, light, every movement and its timing, and its sound exactly as they are.`,
    `@image1 is ${them}: take their face, hair, skin and build${keepClothes ? '' : ' and clothes'}${look ? ` (${look})` : ''}, not the picture's background.`,
    keepClothes ? `${name || 'They'} wear what ${replaced} wears in @video1: ${clothes}.` : '',
    alone ? '' : `Everyone else (${others}) stays exactly as in @video1.`
  ]
  if (beats.length) for (const b of beats) lines.push(`${when(b.seconds)}: ${name || 'they'} ${b.action}.`)
  else lines.push(`${name || 'They'} do exactly what ${replaced} does at every moment, in the same place and at the same size.`)
  if (ending) lines.push(`${name || 'They'} end ${ending}, on the same final frame as @video1.`)
  lines.push('Keep the sound of @video1 unchanged. Keep every character identical throughout. No subtitles, no on-screen text, no watermark.')
  return lines.filter(Boolean).join('\n')
}
export function museSwapRun({ video, picture, projectName = '', ...details } = {}) {
  if (!video?.path) throw new Error('Add the video first.')
  if (!picture) throw new Error('Add a picture of who goes in.')
  const replaced = clean(details.replaced || details.who, 160) || 'the main person'
  const card = { name: clean(details.name, 60) || clean(details.lookShort, 60) || 'The new person', role: 'person', does: `Replaces ${replaced} in the clip`, auto: false }
  const info = video.info || {}
  const aspect = swapAspect(info.width, info.height)
  return {
    request: {
      mode: 'edit',
      engine: 'muse2',
      character: 'none',
      prompt: museSwapPrompt({ ...details, replaced }),
      seconds: museSwapSeconds(info.duration),
      aspect: MUSE_SHAPES.includes(aspect) ? aspect : '16:9',
      previews: 1,
      media: [
        { kind: 'video', path: video.path },
        { kind: 'picture', path: picture, card }
      ]
    },
    asked: null,
    projectId: null,
    projectName: clean(projectName, 80) || `Swap: ${clean(details.name, 40) || 'new person'}`,
    from: 'replace',
    tooLong: Number(info.duration) > MUSE_SWAP_SECONDS.max,
    tooShort: Number(info.duration) > 0 && Number(info.duration) < MUSE_SWAP_SECONDS.min
  }
}

// The shot Create opens with (App's filmShotToCreate): reference mode, the video first and the picture second, so
// they are <Video 1> and <Picture 1>; the video's own shape and length; the picture's card says who it replaces.
// details: what swapPrompt takes (who, name, look ... as above).
export function swapRun({ video, picture, projectName = '', ...details } = {}) {
  if (!video?.path) throw new Error('Add the video first.')
  if (!picture) throw new Error('Add a picture of who goes in.')
  const replaced = clean(details.replaced || details.who, 160) || 'the main person'
  const card = { name: clean(details.name, 60) || clean(details.lookShort, 60) || 'The new person', role: 'person', does: `Replaces ${replaced} in the video: the same moves, the same timing`, auto: false }
  const info = video.info || {}
  return {
    request: {
      mode: 'reference',
      engine: 'h3',
      audio: true,
      character: 'none',
      prompt: swapPrompt({ ...details, replaced }),
      seconds: swapSeconds(info.duration),
      aspect: swapAspect(info.width, info.height),
      media: [
        { kind: 'video', path: video.path },
        { kind: 'picture', path: picture, card }
      ]
    },
    asked: null,
    projectId: null,
    projectName: clean(projectName, 80) || `Swap: ${clean(details.name, 40) || 'new person'}`,
    from: 'replace',
    tooLong: Number(info.duration) > SWAP_MAX_SECONDS
  }
}
