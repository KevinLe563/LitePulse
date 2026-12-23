import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { protocol } from 'electron'
import type { Library } from './library/library.ts'

/** Has to run before the app is ready. */
export function registerMediaProtocol(): void {
  const privileges = { standard: true, secure: true, supportFetchAPI: true, stream: true }
  protocol.registerSchemesAsPrivileged([{ scheme: 'media', privileges }])
}

/** Lets the window show `media://video/<id>` and `media://picture/<id>`, and no other files. */
export function serveMedia(library: () => Library): void {
  protocol.handle('media', async (request) => {
    const { host, pathname } = new URL(request.url)
    const video = library().get(pathname.slice(1))
    if (!video) return new Response(null, { status: 404 })
    return host === 'picture'
      ? serveFile(library().picturePathOf(video.id), 'image/jpeg', request)
      : serveFile(library().pathOf(video), 'video/mp4', request)
  })
}

/** Supports asking for a part of the file, which is how a player jumps around in a video. */
async function serveFile(path: string, type: string, { headers }: Request): Promise<Response> {
  const size = await stat(path).then(
    (file) => file.size,
    () => 0,
  )
  if (size === 0) return new Response(null, { status: 404 })

  const range = headers.get('range')?.match(/^bytes=(\d+)-(\d*)$/)
  const start = Number(range?.[1] ?? 0)
  const end = Math.min(Number(range?.[2] || size), size - 1)
  if (start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
  }
  const body = Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream
  return new Response(body, {
    status: range ? 206 : 200,
    headers: {
      'Accept-Ranges': 'bytes',
      'Content-Type': type,
      'Content-Length': `${end - start + 1}`,
      ...(range && { 'Content-Range': `bytes ${start}-${end}/${size}` }),
    },
  })
}
