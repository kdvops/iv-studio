import { mediaUrl } from './fileurl'

// ComfyUI /view URLs go through the main process's ivmedia:// protocol (see src/main/index.js). A browser
// can't register that scheme, so mediaUrl hands the URL to the web bridge's /ivmedia proxy when IV Studio
// runs in a page.
export const media = (url) => mediaUrl(url ? url.replace(/^https?:\/\/[^/]+\/view\?/, 'ivmedia://view/?') : url)
// The same video's small still (src/service/posters.js), or undefined for anything that isn't a render here
export const poster = (url) => {
  const m = media(url)
  return typeof m === 'string' && m.startsWith('ivmedia://view/') ? m.replace('ivmedia://view/', 'ivmedia://poster/') : undefined
}
