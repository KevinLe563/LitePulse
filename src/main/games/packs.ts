import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { GAME_IDS, type GameId } from '../../shared/games.ts'
import type { GameDownload } from '../../shared/status.ts'
import { writeSafely } from '../files.ts'
import type { GamePack } from './detector.ts'

/** The files are small, so this is enough even for a slow connection. */
const TIMEOUT = 15_000

export interface PackFile {
  name: string
  /** Bytes. */
  size: number
  sha512: string
}

export interface PackOptions {
  /** Where the files are kept. */
  folder: string
  files: Record<GameId, PackFile>
  /** The address of the folder that has the files for this version of the app. */
  source: () => string
  fetch: (address: string, options: { signal: AbortSignal }) => Promise<Response>
  /** Called whenever a bit more of a file has arrived. */
  onProgress: () => void
}

/**
 * The downloaded files, each with what LitePulse has to know about one game. They contain
 * code. So the app comes with their checksums, and never runs anything else.
 */
export class GamePacks {
  private readonly options: PackOptions
  private readonly downloads = new Map<GameId, Promise<void>>()
  private readonly percent = new Map<GameId, number>()

  constructor(options: PackOptions) {
    this.options = options
  }

  get status(): Record<GameId, GameDownload> {
    const entries = GAME_IDS.map((game) => {
      const { size } = this.options.files[game]
      return [game, { size, percent: this.percent.get(game) }]
    })
    return Object.fromEntries(entries)
  }

  /** Makes sure that the file for a game is there. */
  download(game: GameId): Promise<void> {
    let download = this.downloads.get(game)
    if (!download) {
      download = this.fetchIfMissing(game).finally(() => {
        this.downloads.delete(game)
        this.percent.delete(game)
        this.options.onProgress()
      })
      this.downloads.set(game, download)
    }
    return download
  }

  async load(game: GameId): Promise<GamePack> {
    await this.download(game)
    const { default: pack } = await import(/* @vite-ignore */ pathToFileURL(this.pathOf(game)).href)
    return pack
  }

  /** Makes sure that the files for these games are there, and deletes all others. */
  async keepOnly(games: GameId[]): Promise<void> {
    await Promise.all(games.map((game) => this.download(game)))
    if (this.downloads.size > 0) return
    const { folder, files } = this.options
    const wanted = games.map((game) => files[game].name)
    for (const name of await readdir(folder).catch(() => [])) {
      if (!wanted.includes(name)) await rm(join(folder, name), { force: true })
    }
  }

  private async fetchIfMissing(game: GameId): Promise<void> {
    const { folder, files, source, fetch, onProgress } = this.options
    const { name, size, sha512 } = files[game]
    const path = this.pathOf(game)
    const found = await readFile(path).catch(() => undefined)
    if (found && hash(found) === sha512) return

    const chunks: Uint8Array[] = []
    let received = 0
    const add = (chunk: Uint8Array) => {
      chunks.push(chunk)
      received += chunk.length
      this.percent.set(game, Math.min(100, Math.floor((100 * received) / size)))
      onProgress()
    }
    // The player should see at once that something is going on.
    add(new Uint8Array())
    const signal = AbortSignal.timeout(TIMEOUT)
    const response = await fetch(`${source()}/${name}`, { signal })
    if (!response.ok || !response.body) throw new Error(`Status ${response.status} for ${name}`)
    for await (const chunk of response.body) add(chunk)
    const data = Buffer.concat(chunks)
    if (hash(data) !== sha512) throw new Error(`${name} is not the right file`)
    await mkdir(folder, { recursive: true })
    await writeSafely(path, (file) => writeFile(file, data))
  }

  private pathOf(game: GameId): string {
    return join(this.options.folder, this.options.files[game].name)
  }
}

function hash(data: Uint8Array): string {
  return createHash('sha512').update(data).digest('hex')
}
