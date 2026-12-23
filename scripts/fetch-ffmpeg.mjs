// Puts the FFmpeg that is shipped with LitePulse into the folder "vendor".
//
//   npm run ffmpeg              what the app needs
//   npm run ffmpeg -- ffplay    also a video player, for the test of the installed app

import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { inflateRawSync } from 'node:zlib'

const BUILD = 'ffmpeg-9.1-essentials_build'
const SHA256 = 'b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd'
const SOURCES = [
  `https://github.com/GyanD/codexffmpeg/releases/download/9.1/${BUILD}.zip`,
  // Has the same file, but only for as long as it is a recent version.
  `https://www.gyan.dev/ffmpeg/builds/packages/${BUILD}.zip`,
]

const files = {
  'ffmpeg/ffmpeg.exe': 'bin/ffmpeg.exe',
  // FFmpeg may be passed on under the GPL, which has to come along.
  'ffmpeg/LICENSE.txt': 'LICENSE',
  'ffmpeg/README.txt': 'README.txt',
  ...(process.argv.includes('ffplay') && { 'ffplay/ffplay.exe': 'bin/ffplay.exe' }),
}

const zip = await download()
for (const [target, name] of Object.entries(files)) {
  const path = join('vendor', target)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, unpack(zip, `${BUILD}/${name}`))
  console.log(path)
}

async function download() {
  for (const url of SOURCES) {
    console.log(`Downloading ${url}`)
    try {
      const response = await fetch(url)
      if (!response.ok) throw new Error(`The server answered with ${response.status}`)
      const file = Buffer.from(await response.arrayBuffer())
      const sha256 = createHash('sha256').update(file).digest('hex')
      if (sha256 !== SHA256) throw new Error(`This is a different file, with checksum ${sha256}`)
      return file
    } catch (error) {
      console.error(`That didn't work: ${error.message}`)
    }
  }
  throw new Error('FFmpeg could not be downloaded.')
}

/** Reads one file from a zip archive. The list of files is at the end of the archive. */
function unpack(zip, wanted) {
  const end = zip.lastIndexOf(Buffer.from('PK\x05\x06'))
  const count = zip.readUInt16LE(end + 10)
  let entry = zip.readUInt32LE(end + 16)
  for (let i = 0; i < count; i++) {
    const nameEnd = entry + 46 + zip.readUInt16LE(entry + 28)
    if (zip.toString('utf8', entry + 46, nameEnd) === wanted) {
      const isCompressed = zip.readUInt16LE(entry + 10) !== 0
      const size = zip.readUInt32LE(entry + 20)
      const header = zip.readUInt32LE(entry + 42)
      const start = header + 30 + zip.readUInt16LE(header + 26) + zip.readUInt16LE(header + 28)
      const data = zip.subarray(start, start + size)
      return isCompressed ? inflateRawSync(data) : data
    }
    entry = nameEnd + zip.readUInt16LE(entry + 30) + zip.readUInt16LE(entry + 32)
  }
  throw new Error(`The archive has no ${wanted}`)
}
