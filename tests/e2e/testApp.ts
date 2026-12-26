import { spawn } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, rm, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, type ElectronApplication, type Page } from 'playwright'
import { Ffmpeg } from '../../src/main/ffmpeg/ffmpeg.ts'
import { Library } from '../../src/main/library/library.ts'
import type { AppState } from '../../src/shared/api.ts'
import type { Video } from '../../src/shared/library.ts'
import { DEFAULT_GAME_SETTINGS, type Settings } from '../../src/shared/settings.ts'
import { FFMPEG } from '../support/ffmpeg.ts'
import { PATIENCE } from '../support/patience.ts'

/**
 * The app, with a folder of its own for its settings and videos. That is the app that
 * was built last, or an installed one if `LITEPULSE_APP` has the path of its program.
 */
export class TestApp {
  readonly folder: string
  readonly ffmpeg = new Ffmpeg(FFMPEG)
  /** A file that says where to look for updates. Without it, the app doesn't look. */
  updateConfig: string | undefined
  /** Whether the app looks for real games. An installed one always does. */
  findsRealGames = false
  /**
   * The player's folder on the computer, for tests that put something of a game into it. There is
   * no folder for videos in it, which can happen on a real computer too.
   */
  home: string | undefined
  /** Where the app keeps its own files, if it isn't told to use the folder of the test. */
  ownFolder: string | undefined
  page!: Page
  private app: ElectronApplication | undefined

  /** The player has downloaded VALORANT, unless the settings say something else. */
  static async create(settings: Partial<Settings> = {}): Promise<TestApp> {
    const app = new TestApp(await mkdtemp(join(tmpdir(), 'litepulse-')))
    const { libraryFolder } = app
    const games = { valorant: DEFAULT_GAME_SETTINGS.valorant }
    await mkdir(app.userData)
    await writeFile(app.settingsFile, JSON.stringify({ libraryFolder, games, ...settings }))
    // An installed app looks for these in its release, which doesn't exist yet.
    if (process.env.LITEPULSE_APP) await cp('dist/games', app.gamesFolder, { recursive: true })
    return app
  }

  private constructor(folder: string) {
    this.folder = folder
  }

  get libraryFolder() {
    return join(this.folder, 'library')
  }

  /** The app believes that a game is open for as long as this file exists. */
  get gameFile() {
    return join(this.folder, 'game.txt')
  }

  /** What the app has downloaded for the player's games. */
  get gamesFolder() {
    return join(this.userData, 'games')
  }

  get logFile() {
    return join(this.userData, 'logs', 'litepulse.log')
  }

  private get userData() {
    return this.ownFolder ?? join(this.folder, 'data')
  }

  private get settingsFile() {
    return join(this.userData, 'settings.json')
  }

  async open(...args: string[]): Promise<void> {
    await this.launch(...args)
    await this.waitForWindow()
  }

  /** Doesn't wait for a window, because there may be none. */
  async launch(...args: string[]): Promise<void> {
    this.app = await _electron.launch({
      executablePath: process.env.LITEPULSE_APP,
      args: [...this.args, ...args],
      env: {
        ...(process.env as Record<string, string>),
        ...(!this.findsRealGames && { LITEPULSE_TEST_GAME: this.gameFile }),
        ...(this.updateConfig && { LITEPULSE_TEST_UPDATES: this.updateConfig }),
        ...(this.home && { HOME: this.home, USERPROFILE: this.home }),
      },
      // Playwright would otherwise decide between light and dark, and not the app.
      colorScheme: null,
      timeout: 30_000 * PATIENCE,
    })
    const context = this.app.context()
    context.setDefaultTimeout(30_000 * PATIENCE)
    // The overlay closes itself at the end of its animation.
    await context.addInitScript((patience) => {
      if (!location.pathname.endsWith('overlay.html')) return
      addEventListener('DOMContentLoaded', () => {
        document.getElementsByTagName('main')[0].style.animationDuration = `${6 * patience}s`
      })
    }, PATIENCE)
  }

  /** What happens when the player starts the app while it is running. */
  async launchAgain(): Promise<void> {
    // Playwright only knows the program that it has started, which is a shell on Windows.
    const program = await this.evaluate(() => process.execPath)
    spawn(program, this.args, { stdio: 'ignore' })
  }

  async waitForWindow(): Promise<void> {
    if (!this.app) throw new Error('The app is not open')
    this.page = await this.app.firstWindow()
    await this.page.getByRole('navigation').first().waitFor()
  }

  /** A message on top of the game, which closes itself after a few seconds. */
  waitForOverlay(kind: 'hotkey' | 'clipped' = 'hotkey'): Promise<Page> {
    if (!this.app) throw new Error('The app is not open')
    const isOverlay = (page: Page) => page.url().includes(`&${kind}=`)
    const open = this.app.windows().find(isOverlay)
    if (open) return Promise.resolve(open)
    return this.app.waitForEvent('window', { predicate: isOverlay, timeout: 30_000 * PATIENCE })
  }

  private get args() {
    return [
      ...(this.ownFolder ? [] : [`--user-data-dir=${this.userData}`]),
      ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
      ...(process.env.LITEPULSE_APP ? [] : ['.']),
    ]
  }

  /** Runs code in the main process. */
  get evaluate() {
    if (!this.app) throw new Error('The app is not open')
    return this.app.evaluate.bind(this.app)
  }

  /** Waits until the app has closed itself. */
  async waitForExit(): Promise<void> {
    await this.app?.waitForEvent('close')
    this.app = undefined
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
    const rules = () => ({
      cap: Number.POSITIVE_INFINITY,
      recordingsFirst: false,
      keepDays: { clip: 0, recording: 0 },
    })
    const library = new Library({ folder: this.libraryFolder, ffmpeg: this.ffmpeg, rules })
    await library.load()
    await Promise.all(videos.map((video) => this.addVideo(library, video)))
  }

  private async addVideo(library: Library, { starred, ...sample }: SampleVideo): Promise<void> {
    const { kind = 'clip', title, game = 'valorant', duration = 10, size, events = [] } = sample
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
    const { id } = await library.add({ kind, file, title, game, createdAt, duration, events })
    if (starred) await library.update(id, { starred })
  }
}

type SampleVideo = Pick<Video, 'title'> &
  Partial<Pick<Video, 'kind' | 'game' | 'createdAt' | 'duration' | 'size' | 'starred' | 'events'>>
