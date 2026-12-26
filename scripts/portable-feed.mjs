// Writes dist/latest-portable-2.yml beside the portable zip (npm run dist:portable runs it): the version, SHA-512 and
// size the portable copy's updater checks a download against (src/service/portableupdate.js). Publish it with the
// zip on every release. Also writes latest-portable.yml, which versions up to 1.3.1 read: it names the version and no
// zip, so their updater (it deletes other folders beside IV Studio.exe) can't run.  node scripts/portable-feed.mjs [dist folder]
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { OLD_PORTABLE_FEED, PORTABLE_FEED, PORTABLE_ZIP, feedText, oldFeedText } from '../src/service/portableupdate.js'

const dist = path.resolve(process.argv[2] || 'dist')
const zip = path.join(dist, PORTABLE_ZIP)
if (!fs.existsSync(zip)) throw new Error(`No ${zip}; run npm run dist:portable first.`)
const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'))
const hash = crypto.createHash('sha512')
await new Promise((resolve, reject) => fs.createReadStream(zip).on('data', (d) => hash.update(d)).on('end', resolve).on('error', reject))
const out = path.join(dist, PORTABLE_FEED)
fs.writeFileSync(out, feedText({ version, sha512: hash.digest('base64'), size: fs.statSync(zip).size }))
fs.writeFileSync(path.join(dist, OLD_PORTABLE_FEED), oldFeedText({ version }))
console.log(`wrote ${out} (${version}), and ${OLD_PORTABLE_FEED} with no zip for older copies`)
