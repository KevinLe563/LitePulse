import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { type Video, videoSchema } from '../../shared/library.ts'
import { repair, savePicture } from '../ffmpeg/edit.ts'
import type { Ffmpeg } from '../ffmpeg/ffmpeg.ts'
import { TEMPORARY_NAME, writeSafely } from '../files.ts'
import { planCleanup, type StorageRules, totalSize } from './cleanup.ts'

const FOLDERS: Record<Video['kind'], string> = { recording: 'Recordings', clip: 'Clips' }
const DETAILS_FOLDER = '.litepulse'

type NewVideo = Omit<Video, 'id' | 'size' | 'starred'>

/**
 * The recordings and clips, kept as ordinary files in one folder.
 *
 * What the app knows about each video, such as its star, sits next to it in a
 * hidden folder. There is no database, so the folder can be moved or copied freely.
 */
export class Library {
  readonly folder: string
  private readonly ffmpeg: Ffmpeg
  private readonly onChange: () => void
  private readonly videos = new Map<string, Video>()
  private saving: Promise<unknown> = Promise.resolve()

  constructor(folder: string, ffmpeg: Ffmpeg, onChange: () => void = () => {}) {
    this.folder = folder
    this.ffmpeg = ffmpeg
    this.onChange = onChange
  }

  /** Reads the folder, and mends what a crash or the player's own clean-up left behind. */
  async load(): Promise<void> {
    for (const name of [...Object.values(FOLDERS), DETAILS_FOLDER]) {
      const folder = join(this.folder, name)
      await mkdir(folder, { recursive: true })
      for (const file of await readdir(folder)) {
        if (TEMPORARY_NAME.test(file)) await rm(join(folder, file), { force: true })
      }
    }

    for (const name of await readdir(join(this.folder, DETAILS_FOLDER))) {
      if (!name.endsWith('.json')) continue
      const video = await readDetails(join(this.folder, DETAILS_FOLDER, name))
      if (video && existsSync(this.pathOf(video))) this.videos.set(video.id, video)
      else if (video) await this.forget(video.id)
    }
    this.onChange()

    await this.adoptNewFiles()
    for (const video of this.list()) {
      if (video.unfinished) await this.finish(video.id, { needsRepair: true }).catch(() => {})
      else if (!existsSync(this.picturePathOf(video.id))) await this.savePicture(video)
    }
  }

  /** Newest first. */
  list(): Video[] {
    return [...this.videos.values()].sort((a, b) => b.recordedAt - a.recordedAt)
  }

  get(id: string): Video | undefined {
    return this.videos.get(id)
  }

  pathOf(video: Video): string {
    return join(this.folder, video.file)
  }

  picturePathOf(id: string): string {
    return join(this.folder, DETAILS_FOLDER, `${id}.jpg`)
  }

  /** A free file name for a new video, such as "Clips/VALORANT 2026-01-31 20-15-04 Double kill.mp4". */
  newFile(kind: Video['kind'], name: string): string {
    const safeName = name.replace(/[<>:"/\\|?*]/g, '-').slice(0, 120)
    for (let n = 1; ; n++) {
      const file = `${FOLDERS[kind]}/${safeName}${n > 1 ? ` (${n})` : ''}.mp4`
      if (!existsSync(join(this.folder, file))) return file
    }
  }

  async add(details: NewVideo): Promise<Video> {
    const video = { ...details, id: randomUUID(), size: 0, starred: false }
    video.size = await this.sizeOf(video)
    await this.save(video)
    if (!video.unfinished) await this.savePicture(video)
    this.onChange()
    return video
  }

  async update(id: string, changes: Partial<Omit<Video, 'id' | 'file'>>): Promise<void> {
    const video = this.videos.get(id)
    if (!video) return
    await this.save({ ...video, ...changes })
    this.onChange()
  }

  /** Completes a recording: from here on it can be played, edited and deleted. */
  async finish(id: string, { needsRepair }: { needsRepair: boolean }): Promise<void> {
    const video = this.videos.get(id)
    if (!video) return
    if (needsRepair) await repair(this.ffmpeg, this.pathOf(video))
    const { duration } = await this.ffmpeg.probe(this.pathOf(video))
    const finished = { ...video, duration, size: await this.sizeOf(video), unfinished: undefined }
    await this.save(finished)
    await this.savePicture(finished)
    this.onChange()
  }

  /**
   * Deletes a video. The file goes first, because it may be in use, and then the
   * video has to stay in the library.
   */
  async remove(id: string, removeFile: (path: string) => Promise<void> = rm): Promise<void> {
    const video = this.videos.get(id)
    if (!video) return
    await removeFile(this.pathOf(video))
    this.videos.delete(id)
    await this.forget(id)
    this.onChange()
  }

  /** Measures a recording in progress, so that it counts towards the storage cap. */
  async measure(id: string): Promise<void> {
    const video = this.videos.get(id)
    if (!video) return
    video.size = await this.sizeOf(video)
    this.onChange()
  }

  totalSize(): number {
    return totalSize(this.list())
  }

  /** Deletes old videos until the library fits the cap, and returns what it deleted. */
  async enforceCap(rules: StorageRules): Promise<Video[]> {
    const deleted: Video[] = []
    // A file that can't be deleted now is tried again next time.
    for (const video of planCleanup(this.list(), rules)) {
      await this.remove(video.id).then(
        () => deleted.push(video),
        () => {},
      )
    }
    return deleted
  }

  /** Adds videos that have no details, such as ones copied into the folder. */
  private async adoptNewFiles(): Promise<void> {
    const known = new Set(this.list().map((video) => video.file))
    for (const kind of ['recording', 'clip'] as const) {
      for (const name of await readdir(join(this.folder, FOLDERS[kind]))) {
        const file = `${FOLDERS[kind]}/${name}`
        if (!name.toLowerCase().endsWith('.mp4') || known.has(file)) continue
        const path = join(this.folder, file)
        const info = await this.ffmpeg.probe(path).catch(() => undefined)
        if (!info) continue
        await this.add({
          kind,
          file,
          title: basename(name, '.mp4'),
          game: 'valorant',
          recordedAt: (await stat(path)).mtimeMs,
          duration: info.duration,
          events: [],
        })
      }
    }
  }

  private async savePicture(video: Video): Promise<void> {
    const highlight = video.events.find((event) => event.kind === 'kill') ?? video.events[0]
    const time = highlight?.time ?? video.duration / 2
    const target = this.picturePathOf(video.id)
    // The library works without pictures.
    await savePicture(this.ffmpeg, this.pathOf(video), time, target).catch(() => {})
  }

  private async sizeOf(video: Video): Promise<number> {
    return (await stat(this.pathOf(video))).size
  }

  private save(video: Video): Promise<void> {
    this.videos.set(video.id, video)
    const target = join(this.folder, DETAILS_FOLDER, `${video.id}.json`)
    const text = JSON.stringify(video, null, 2)
    // One at a time, so that the last change is also the last one written.
    const save = this.saving.then(() => writeSafely(target, (file) => writeFile(file, text)))
    this.saving = save.catch(() => {})
    return save
  }

  private async forget(id: string): Promise<void> {
    await rm(join(this.folder, DETAILS_FOLDER, `${id}.json`), { force: true })
    await rm(this.picturePathOf(id), { force: true })
  }
}

async function readDetails(file: string): Promise<Video | undefined> {
  try {
    return videoSchema.parse(JSON.parse(await readFile(file, 'utf8')))
  } catch {
    return undefined
  }
}
