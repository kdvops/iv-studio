// The languages voice typing offers (Settings → Voice typing), shared by the window and the main process
// (voicetype.js). No Node imports, so the window can use it too.
// Whisper's own codes. Automatic lets Whisper tell from the first 30 seconds.
export const VT_LANGUAGES = [
  ['auto', 'Automatic'],
  ['en', 'English'],
  ['es', 'Spanish'],
  ['fr', 'French'],
  ['de', 'German'],
  ['it', 'Italian'],
  ['pt', 'Portuguese'],
  ['nl', 'Dutch'],
  ['pl', 'Polish'],
  ['sv', 'Swedish'],
  ['tr', 'Turkish'],
  ['ru', 'Russian'],
  ['uk', 'Ukrainian'],
  ['ar', 'Arabic'],
  ['hi', 'Hindi'],
  ['ja', 'Japanese'],
  ['ko', 'Korean'],
  ['zh', 'Chinese']
]
// a code Whisper is given, or null for Automatic (and for anything not in the list)
export const vtLanguage = (code) => (code && code !== 'auto' && VT_LANGUAGES.some(([c]) => c === code) ? code : null)
