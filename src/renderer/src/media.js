import { mediaUrl } from './fileurl'

// ComfyUI /view URLs go through the main process's ivmedia:// protocol (see src/main/index.js). A browser
// can't register that scheme, so mediaUrl hands the URL to the web bridge's /ivmedia proxy when IV Studio
// runs in a page.
export const media = (url) => mediaUrl(url ? url.replace(/^https?:\/\/[^/]+\/view\?/, 'ivmedia://view/?') : url)
