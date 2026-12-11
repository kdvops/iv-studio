// Where a media URL actually points. On the desktop the main process answers the ivfile:// and ivmedia:// schemes
// (src/main/index.js); a browser can't register a scheme, so the web bridge serves the same bytes under /ivfile and
// /ivmedia on its own origin (src/service/webbridge.js). Every screen builds the desktop URL and this rewrites it, so
// there is one way to name a file and one place that knows how a browser fetches it.
export const mediaUrl = (url) => {
  if (!url || !window.ivstudio?.web) return url
  return url.replace(/^ivfile:\/\//, '/ivfile/').replace(/^ivmedia:\/\//, '/ivmedia/')
}
