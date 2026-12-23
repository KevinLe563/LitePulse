import { mkdir, mkdtemp, readFile, rm, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, type ElectronApplication, type Page } from 'playwright'
import { Ffmpeg } from '../../src/main/ffmpeg/ffmpeg.ts'
import { Library } from '../../src/main/library/library.ts'
import type { AppState } from '../../src/shared/api.ts'
import type { GameEvent } from '../../src/shared/events.ts'
import type { Video } from '../../src/shared/library.ts'
import type { Settings } from '../../src/shared/settings.ts'
import { FFMPEG } from '../support/ffmpeg.ts'

/**
 * The app, with a folder of its own for its settings and videos. That is the app that
 * was built last, or an installed one if `LITEPULSE_APP` has the path of its program.
 */
export class TestApp {
  readonly folder: string
  readonly ffmpeg = new Ffmpeg(FFMPEG)
  page!: Page
  private app: ElectronApplication | undefined

  static async create(settings: Partial<Settings> = {}): Promise<TestApp> {
    const app = new TestApp(await mkdtemp(join(tmpdir(), 'litepulse-')))
    const libraryFolder = app.libraryFolder
    await mkdir(app.userData)
    await writeFile(app.settingsFile, JSON.stringify({ libraryFolder, ...settings }))
    return app
  }

  private constructor(folder: string) {
    this.folder = folder
  }

  get libraryFolder() {
    return join(this.folder, 'library')
  }

  /** The app believes that VALORANT is open for as long as this file exists. */
  get gameFile() {
    return join(this.folder, 'game.txt')
  }

  get logFile() {
    return join(this.userData, 'logs', 'litepulse.log')
  }

  private get userData() {
    return join(this.folder, 'data')
  }

  private get settingsFile() {
    return join(this.userData, 'settings.json')
  }

  async open(): Promise<void> {
    const { LITEPULSE_APP } = process.env
    this.app = await _electron.launch({
      executablePath: LITEPULSE_APP,
      args: [
        `--user-data-dir=${this.userData}`,
        ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
        ...(LITEPULSE_APP ? [] : ['.']),
      ],
      env: { ...(process.env as Record<string, string>), LITEPULSE_TEST_GAME: this.gameFile },
      // Playwright would otherwise decide between light and dark, and not the app.
      colorScheme: null,
    })
    this.page = await this.app.firstWindow()
    await this.page.getByRole('navigation').first().waitFor()
  }

  /** Runs code in the main process. */
  get evaluate() {
    if (!this.app) throw new Error('The app is not open')
    return this.app.evaluate.bind(this.app)
  }

  async close(): Promise<void> {
    await this.app?.close()
    this.app = undefined
  }

  async remove(): Promise<void> {
    await this.close()
    await rm(this.folder, { recursive: true, force: true, maxRetries: 5 })
  }

  state(): Promise<AppState> {
    return this.page.evaluate(() => window.litepulse.call('getState'))
  }

  async savedSettings(): Promise<Settings> {
    return JSON.parse(await readFile(this.settingsFile, 'utf8'))
  }

  /** Puts videos into the library while the app is closed. */
  async addVideos(videos: Array<SampleVideo>): Promise<void> {
    const rules = () => ({ cap: Number.POSITIVE_INFINITY, recordingsFirst: false })
    const library = new Library({ folder: this.libraryFolder, ffmpeg: this.ffmpeg, rules })
    await library.load()
    await Promise.all(videos.map((video) => this.addVideo(library, video)))
  }

  private async addVideo(library: Library, { starred, ...sample }: SampleVideo): Promise<void> {
    const { kind = 'clip', title, duration = 10, size, events = [] } = sample
    const file = library.newFile(kind, title)
    await this.ffmpeg.run([
      ...['-f', 'lavfi', '-i', `testsrc2=size=640x360:rate=30:duration=${duration}`],
      ...['-f', 'lavfi', '-i', `sine=frequency=330:duration=${duration}`],
      ...['-c:v', 'libx264', '-preset', 'ultrafast', '-g', '30', '-pix_fmt', 'yuv420p'],
      ...['-c:a', 'aac', '-movflags', '+faststart', join(this.libraryFolder, file)],
    ])
    // The file seems large, without all those bytes ever being written.
    if (size) await truncate(join(this.libraryFolder, file), size)
    const createdAt = sample.createdAt ?? Date.now()
    const details = { kind, file, title, game: 'valorant', createdAt, duration, events } as const
    const { id } = await library.add(details)
    if (starred) await library.update(id, { starred })
  }
}

type SampleVideo = Partial<Pick<Video, 'kind' | 'createdAt' | 'duration' | 'size' | 'starred'>> & {
  title: string
  events?: GameEvent[]
}
