// The IV Cloud pop-up on the Dashboard: "coming" while IV Cloud is switched off (ivcloudswitch.js), "open" once it is
// on. Each is shown once ever, whatever the person does with it (settings.cloudNews keeps the one last seen).
// It stays away while it would be in the way or pointless: on the launch the welcome wizard is on, in Incognito, for
// someone on the list already ("coming") or signed in already ("open"), and while there's no list to join.
export function cloudNewsToShow({ on, seen = null, onboarded, incognito, betaOpen, betaJoined, signedIn }) {
  if (!onboarded || incognito) return null
  if (on) return seen === 'open' || signedIn ? null : 'open'
  return seen || !betaOpen || betaJoined ? null : 'soon'
}
