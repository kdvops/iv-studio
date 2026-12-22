// IV Cloud in the window: switched off for IV Studio 1.3 (Matthew, 2026-12-21: "Hide the IV Cloud card for now"),
// because IV Cloud's server functions and its /studio-signin page aren't live yet. Off, nothing in the window offers it
// (the Cloud page's card, sign-in, credits and plans; the top bar's credits; the price question), the cloud-provider
// switch refuses it, and a saved choice of IV Cloud reads as Modal on this PC (readSettings). Its code stays as it is:
// set ON to true to bring all of it back. IV_STUDIO_IVCLOUD=1 turns it on for one run (tests, window checks) in the
// main process; the window follows what the main process reports (cloud:status ivcloudOn).
const ON = false
export const IV_CLOUD_ON = ON || globalThis.process?.env?.IV_STUDIO_IVCLOUD === '1'
