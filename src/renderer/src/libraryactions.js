// The Library viewer's actions (MediaLibrary.jsx): Delete (main: library:delete), and Use these settings / Re-roll,
// which open Create with how a shot or a picture set was made.
// What Delete can take from the Library for this version (main: library:delete), in words that say what goes and
// what stays. A shot or a sequence leaves IV Studio the way Shots and Sequences delete one; its videos stay on disk.
export function deleteChoices(item, set) {
  const kind = String(item.set || '').split(':')[0]
  const n = set?.items?.length || 1
  const name = set?.name || item.label
  if (kind === 'project') return [{ label: 'Delete shot', title: `Delete the shot “${name}”?`, message: `The shot and ${n === 1 ? 'its take' : `all ${n} of its versions`} leave IV Studio. The video files stay in ComfyUI’s output folder.` }]
  if (kind === 'sequence') return [{ label: 'Delete sequence', title: `Delete the sequence “${name}”?`, message: `The sequence, its shots and ${n === 1 ? 'its version' : `all ${n} versions`} leave IV Studio. The video files stay in ComfyUI’s output folder.` }]
  if (kind === 'image')
    return n > 1
      ? [
          { label: 'Delete this picture', title: `Delete ${item.variant || 'this picture'}?`, message: 'This picture’s file is deleted from this PC. The rest of the set stays.' },
          { label: `Delete all ${n}`, all: true, title: `Delete all ${n} pictures of “${name}”?`, message: `All ${n} picture files are deleted from this PC.` }
        ]
      : [{ label: 'Delete picture', all: true, title: `Delete “${name}”?`, message: 'The picture file is deleted from this PC.' }]
  if (kind === 'music') return [{ label: 'Delete song', title: `Delete the song “${name}”?`, message: 'The song file is deleted from this PC.' }]
  if (kind === 'sound') return [{ label: n > 1 ? `Delete sound (${n} takes)` : 'Delete sound', title: `Delete the sound “${name}”?`, message: n > 1 ? `All ${n} takes are deleted from this PC.` : 'The sound file is deleted from this PC.' }]
  if (kind === 'line') return [{ label: 'Delete voice line', title: 'Delete this voice line?', message: 'The line leaves Voices → Lines, and its file is deleted from this PC.' }]
  if (kind === 'clipfx') return [{ label: 'Delete effect', title: `Delete the effect “${name}”?`, message: n > 1 ? `All ${n} of its videos are deleted from this PC.` : 'Its video is deleted from this PC.' }]
  if (kind === 'edit' && String(item.key).startsWith('export:')) return [{ label: 'Delete this export', title: 'Delete this export?', message: `The exported video is deleted from this PC. The edit “${name}” stays as it is.` }]
  return []
}

// Use these settings / Re-roll: what this version can open Create with. A shot made in Create opens its run (the
// shot's own Edit run: prompt, character, pictures, LoRAs, sampler, size, length, seed); a picture set made from words
// or as an edit opens Create → Image with its model, LoRAs, sampler and sizes. A sequence, a Replace, a song or a line
// isn't made in Create, so it has none.
export function reuseKind(item) {
  if (item.projectId && item.jobId && item.group !== 'Replace') return 'shot'
  // a set made from references comes back in Reference, with its pictures, roles and shape (Images.jsx againFrom)
  if (item.imageId && ['generate', 'edit', 'reference'].includes(item.imageMode)) return 'image'
  return null
}

// The run a version came from: a final or an enhanced copy goes up to the takes it was made from.
export function runOf(jobs, jobId) {
  let j = (jobs || []).find((x) => x.id === jobId)
  for (let k = 0; j && j.kind !== 'previews' && k < 4; k++) j = jobs.find((x) => x.id === j.parent)
  return j?.kind === 'previews' && j.plan?.request ? j : null
}

// The run as Create gets it (App.jsx editRun): the same seed for Use these settings, a new one ('') for Re-roll.
export function reuseRun(run, reroll) {
  return { ...run, plan: { ...run.plan, request: { ...run.plan.request, seed: reroll ? '' : run.plan.request.seed } } }
}
