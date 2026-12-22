// GitHub #94: on AMD graphics cards under Windows (ROCm builds of PyTorch: RX 7900 XTX, RX 9070 XT), ComfyUI itself
// stops with a memory access violation (0xC0000005) while it renders MiniMax H3, usually on the second render after
// it starts. It is ComfyUI's own problem, reported as Comfy-Org/ComfyUI#17624 (and #17929): the crash is inside
// ComfyUI's model loading and AMD's HIP runtime, in native code, and it isn't running out of memory. The people there
// tried --lowvram, --highvram, --disable-dynamic-vram, --disable-pinned-memory, --disable-smart-memory, --reserve-vram 0
// and the text encoder on the CPU: it still crashed with each. So IV Studio adds no launch flags (it starts the
// person's own launcher and never sets ComfyUI's flags anyway).
//
// What the reporter's logs do show: the first render after ComfyUI starts goes through, every time; the crash comes on a
// later one, while ComfyUI loads its models again with the last render's models still loaded (its log shows no model
// file being read again: they came from ComfyUI's cache). So with the AMD crash guard on (Settings → Your PC, on unless
// turned off), IV Studio asks ComfyUI to free its memory before every H3 render, and the render starts the way the first
// one after a start does. From ComfyUI's source (main.py prompt_worker, server.py /free): unload_models unloads every
// model, free_memory also forgets cached node results (the executor's reset), so the model loaders run again; and
// ComfyUI does that only while its queue is empty, so IV Studio asks only then (asked with renders waiting, it would
// land after all of them, not between). It is a workaround that may help, not a fix: nobody has run it on an AMD card
// yet. When a render is lost on such a ComfyUI, the failure says what is known and what to do.
//
// Only for a ComfyUI on this PC that runs on Windows with an AMD card. NVIDIA, Macs, Linux and the cloud are unchanged.

export const AMD_ISSUE_URL = 'https://github.com/Comfy-Org/ComfyUI/issues/17624'

// Whether a ComfyUI's /system_stats says it runs on Windows with an AMD card: its OS (sys.platform, 'nt' on older
// ComfyUI) and either a ROCm (HIP) PyTorch, whose version reads like "2.9.1+rocm7.2.1", or an AMD graphics card as its
// device ("cuda:0 AMD Radeon RX 7900 XTX : native"). The CPU never counts.
export function rocmWindows(stats) {
  const os = String(stats?.system?.os || '').toLowerCase()
  if (!['nt', 'win32', 'windows'].includes(os)) return false
  if (/rocm|hip/i.test(String(stats?.system?.pytorch_version || ''))) return true
  return (stats?.devices || []).some((d) => d?.type !== 'cpu' && /\b(amd|radeon|instinct)\b/i.test(String(d?.name || '')))
}

// Whether to ask ComfyUI to free its memory before this render: the guard is on, the graph runs MiniMax H3 (h3: its
// h3Kind), this PC's ComfyUI is on Windows with an AMD card, and its queue is empty (nothing running, nothing waiting).
export function freeBeforeRender({ guard = false, h3 = null, local = true, rocm = false, queue = null } = {}) {
  if (!guard || !h3 || !local || !rocm) return false
  return !queue?.queue_running?.length && !queue?.queue_pending?.length
}

// A render lost on such a ComfyUI (studio.js lostByComfy). failures.js shows it as "ComfyUI stopped on your AMD card".
export const AMD_LOST_JOB = `ComfyUI no longer has this render: it stopped before the render finished. If it stopped by itself, on an AMD graphics card under Windows this is most likely ComfyUI's known crash with MiniMax H3 (memory access violation, 0xC0000005, ${AMD_ISSUE_URL}), not something in this render.`
