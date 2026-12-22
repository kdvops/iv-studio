// Where a render with no per-run price actually runs, for the cards that say so (GitHub #113). "Free · this PC" only
// when ComfyUI is on this PC; on the person's own cloud GPU (RunPod or Modal) the GPU time is billed by the second, and
// Comfy Cloud bills per run, so neither says Free. settings: the window's settings (target, cloudProvider).
export function renderPlace(settings) {
  const s = settings || {}
  if (s.target !== 'cloud') return { where: 'local', free: true, label: 'Free · this PC', title: 'Runs on your graphics card, free.' }
  const provider = s.cloudProvider || 'modal'
  if (provider === 'comfycloud') return { where: 'comfycloud', free: false, label: 'Comfy Cloud · per run', title: 'Runs on Comfy Cloud, billed per run on your Comfy plan.' }
  const name = provider === 'runpod' ? 'RunPod' : 'Modal'
  return { where: 'cloud', free: false, label: 'Cloud GPU · by the second', title: `Runs on your ${name} cloud GPU, billed by the second while it runs.` }
}

// Making a RefMod: free when it's made on this PC, else on the cloud GPU renders go to
export function refmodChip(settings) {
  const p = renderPlace(settings)
  return p.free ? 'Free on your PC' : p.where === 'comfycloud' ? 'On Comfy Cloud' : 'On your cloud GPU'
}
