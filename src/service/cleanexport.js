// Clean exports (Settings → Incognito): files that leave IV Studio carry no prompt, workflow, seed or settings.
// ComfyUI writes the whole graph (prompt, seed, models) into the PNGs it saves, and Video Helper Suite writes it into
// its videos' comment; ffmpeg passes a source's tags on to what it makes from it. So a file on its way out:
//   PNG   loses its text chunks (tEXt, zTXt, iTXt: ComfyUI's "prompt" and "workflow", A1111's "parameters"), eXIf and tIME
//   JPEG  loses EXIF and XMP (APP1), Photoshop/IPTC and other APP blocks, and comments; JFIF, the colour profile and
//         Adobe's colour block stay, so it looks the same
//   WebP  loses its EXIF and XMP chunks
//   video and sound are remuxed with ffmpeg (-map_metadata -1, stream tags and chapters dropped; no re-encode)
// On by default in Incognito; Settings can apply it in the normal space too (cleanExportsEverywhere).
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

export const cleanExportsOn = (settings, incognito) => (incognito ? settings?.incognitoCleanExports !== false : !!settings?.cleanExportsEverywhere)

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
// the chunks a picture needs to look the same (APNG's too); everything else (text, EXIF, time) goes
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'pHYs', 'bKGD', 'hIST', 'sPLT', 'acTL', 'fcTL', 'fdAT', 'cICP', 'mDCv', 'cLLi'])
export function stripPng(buf) {
  if (buf.length < 8 || !buf.subarray(0, 8).equals(PNG_SIG)) return buf
  const parts = [PNG_SIG]
  let i = 8
  while (i + 12 <= buf.length) {
    const len = buf.readUInt32BE(i)
    const type = buf.toString('latin1', i + 4, i + 8)
    const end = i + 12 + len
    if (end > buf.length) break
    if (PNG_KEEP.has(type)) parts.push(buf.subarray(i, end))
    i = end
    if (type === 'IEND') break
  }
  return Buffer.concat(parts)
}

// APPn markers kept: APP0 (JFIF), APP2 only as the ICC colour profile, APP14 (Adobe's colour transform)
export function stripJpeg(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return buf
  const parts = [buf.subarray(0, 2)]
  let i = 2
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) return buf // not where a marker should be: leave the file as it was
    const m = buf[i + 1]
    if (m === 0xff) {
      i++
      continue
    }
    if (m === 0xd9) {
      parts.push(buf.subarray(i))
      return Buffer.concat(parts)
    }
    // markers without a length
    if ((m >= 0xd0 && m <= 0xd7) || m === 0x01) {
      parts.push(buf.subarray(i, i + 2))
      i += 2
      continue
    }
    const len = buf.readUInt16BE(i + 2)
    const end = i + 2 + len
    if (end > buf.length) return buf
    if (m === 0xda) {
      // start of scan: the picture itself, to the end
      parts.push(buf.subarray(i))
      return Buffer.concat(parts)
    }
    const app = m >= 0xe0 && m <= 0xef
    const icc = m === 0xe2 && buf.toString('latin1', i + 4, i + 15) === 'ICC_PROFILE'
    const drop = m === 0xfe || (app && !(m === 0xe0 || m === 0xee || icc))
    if (!drop) parts.push(buf.subarray(i, end))
    i = end
  }
  return Buffer.concat(parts)
}

export function stripWebp(buf) {
  if (buf.length < 12 || buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WEBP') return buf
  const chunks = []
  let i = 12
  while (i + 8 <= buf.length) {
    const type = buf.toString('latin1', i, i + 4)
    const len = buf.readUInt32LE(i + 4)
    const end = i + 8 + len + (len % 2)
    if (i + 8 + len > buf.length) break
    if (type !== 'EXIF' && type !== 'XMP ') chunks.push(Buffer.from(buf.subarray(i, Math.min(end, buf.length))))
    i = end
  }
  // VP8X says which extras follow: the EXIF (0x08) and XMP (0x04) flags come off with them
  const x = chunks.find((c) => c.toString('latin1', 0, 4) === 'VP8X')
  if (x) x[8] &= ~0x0c
  const body = Buffer.concat(chunks)
  const head = Buffer.alloc(12)
  head.write('RIFF', 0, 'latin1')
  head.writeUInt32LE(body.length + 4, 4)
  head.write('WEBP', 8, 'latin1')
  return Buffer.concat([head, body])
}

const PICTURES = { '.png': stripPng, '.jpg': stripJpeg, '.jpeg': stripJpeg, '.webp': stripWebp }
const MEDIA = /\.(mp4|m4v|mov|mkv|webm|avi|mp3|m4a|aac|wav|flac|ogg|opus)$/i

// ffmpeg copies every stream as it is and writes no tags of its own (bitexact leaves out its "encoder" tag)
export function remuxArgs(src, dest) {
  return ['-v', 'error', '-y', '-i', src, '-map', '0:v?', '-map', '0:a?', '-map', '0:s?', '-c', 'copy', '-map_metadata', '-1', '-map_metadata:s', '-1', '-map_chapters', '-1', '-fflags', '+bitexact', '-flags:v', '+bitexact', '-flags:a', '+bitexact', dest]
}
function run(ffmpeg, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpeg, args, { windowsHide: true })
    let err = ''
    p.stderr.on('data', (d) => (err += d))
    p.on('error', reject)
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`Couldn’t clean the file: ${err.trim().split('\n').pop() || `ffmpeg exited ${code}`}`))))
  })
}

// Cleans a file in place. Returns what was done: 'picture', 'media' or null (a kind it leaves alone: text, XML, zips).
export async function cleanFile(file, { ffmpeg } = {}) {
  const ext = path.extname(file).toLowerCase()
  if (PICTURES[ext]) {
    const before = fs.readFileSync(file)
    const after = PICTURES[ext](before)
    if (after !== before && !after.equals(before)) {
      fs.writeFileSync(`${file}.clean`, after)
      fs.renameSync(`${file}.clean`, file)
    }
    return 'picture'
  }
  if (MEDIA.test(file)) {
    if (!ffmpeg) throw new Error('Couldn’t clean the file: ffmpeg is missing.')
    const tmp = path.join(path.dirname(file), `.${path.basename(file, ext)}.clean${ext}`)
    try {
      await run(ffmpeg, remuxArgs(file, tmp))
      fs.renameSync(tmp, file)
    } finally {
      fs.rmSync(tmp, { force: true })
    }
    return 'media'
  }
  return null
}

// A clean copy of src at dest (src itself is left as it is)
export async function cleanCopy(src, dest, opts = {}) {
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.copyFileSync(src, dest)
  try {
    await cleanFile(dest, opts)
  } catch (err) {
    fs.rmSync(dest, { force: true })
    throw err
  }
  return dest
}

// The cleaner the app and the MCP server hand to exports: cleans a file when clean exports apply right now
export const cleanerFor = ({ settings, incognito, ffmpeg }) => async (file) => (file && cleanExportsOn(settings(), incognito) ? cleanFile(file, { ffmpeg }) : null)
