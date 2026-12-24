import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { protocol } from 'electron'
import { GAME_IDS } from '../shared/games.ts'
import type { Library } from './library/library.ts'
import type { Songs } from './library/songs.ts'
import type { InstalledGames } from './windows/installedGames.ts'

/** Has to run before the app is ready. */
export function registerMediaProtocol(): void {
  const privileges = { standard: true, secure: true, supportFetchAPI: true, stream: true }
  protocol.registerSchemesAsPrivileged([{ scheme: 'media', privileges }])
}

interface MediaSources {
  library: () => Library
  songs: Songs
  readIcon: InstalledGames['readIcon']
}

/**
 * Lets the window show `media://video/<id>`, `media://picture/<id>`, `media://song/<id>` and
 * `media://icon/<game>`, and no other files.
 */
export function serveMedia({ library, songs, readIcon }: MediaSources): void {
  protocol.handle('media', async (request) => {
    const { host, pathname } = new URL(request.url)
    const id = pathname.slice(1)
    if (host === 'icon') {
      const game = GAME_IDS.find((game) => game === id)
      const icon = game && (await readIcon(game))
      if (!icon) return new Response(null, { status: 404 })
      return new Response(new Uint8Array(icon), { headers: { 'Content-Type': 'image/png' } })
    }
    if (host === 'song') {
      const path = await songs.pathOf(id)
      return path ? serveFile(path, 'audio/wav', request) : new Response(null, { status: 404 })
    }
    const video = library().get(id)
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
