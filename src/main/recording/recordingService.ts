import { statfs } from 'node:fs/promises'
import { countEvents } from '../../shared/events.ts'
import { GAMES, type GameId } from '../../shared/games.ts'
import type { Video } from '../../shared/library.ts'
import type { Settings } from '../../shared/settings.ts'
import type { RecorderStatus } from '../../shared/status.ts'
import { GIGABYTE } from '../../shared/storage.ts'
import type { CaptureSource } from '../ffmpeg/capture.ts'
import { SOFTWARE_ENCODER } from '../ffmpeg/encoders.ts'
import type { GamePack } from '../games/detector.ts'
import type { SourceSettings } from './chooseSource.ts'
import { LiveRecording, type RecordingResult, type RecordingTools } from './liveRecording.ts'
import type { SoundSource } from './recorder.ts'
import type { FindGames, GameWindow, RunningGame } from './runningGame.ts'

export interface ServiceOptions {
  findGames: FindGames
  /** Picks what to record, given how often recording this game has failed already. */
  chooseSource: (window: GameWindow, settings: SourceSettings, failures: number) => CaptureSource
  settings: () => Settings
  /** For how many seconds the player hasn't touched the mouse or the keyboard. */
  idleTime: () => number
  /** After how many seconds a player is away. */
  idleAfter?: number
  loadPack: (game: GameId) => Promise<GamePack>
  /** Waits until it is known what the graphics card can do, and the library is open. */
  tools: () => Promise<Pick<RecordingTools, 'ffmpeg' | 'scaler' | 'encoder' | 'library' | 'log'>>
  /** Called before each recording, and returns what to listen to. */
  chooseSound: (gameProcess: number) => SoundSource | undefined
  onStatus: () => void
  /** Called when a game has been opened, even if it isn't recorded. */
  onLaunched: (game: GameId) => void
  /** Called when the recording of a newly launched game has started. */
  onStarted: (game: GameId, window: GameWindow) => void
  /** Called when a clip that the player asked for with `clipNow` is ready. */
  onClipSaved: (clip: Video) => void
  /** Called when a game has ended and all its clips are ready. */
  onFinished: (result: RecordingResult) => void
  /** Called when there is no way to tell what happens in the game that is being recorded. */
  onBlind: (game: GameId, error: unknown) => void
  /** Called for anything else that the player should know about. */
  onProblem: (message: string, error?: unknown) => void
}

const LOOK_INTERVAL = 2000
/** During a pause, every moment counts once the player is back. */
const WAKE_INTERVAL = 250
/** Moving the mouse all the time in another window is no reason to look. In seconds. */
const WAKE_AFTER = 5
/** Long enough to watch the others until the next round. In seconds. */
const IDLE_AFTER = 180
const STORAGE_INTERVAL = 10_000
/** A recording needs this much space on the disk to start, and stops at half of it. */
const FREE_SPACE = 2 * GIGABYTE
/** A recording that ends by itself this soon counts as a failure. In milliseconds. */
const EARLY_END = 10_000

/**
 * For how many looks a window has to have a new size before the recording starts over. When the
 * player comes back to the game from another window, it can take a moment to get its size back.
 */
const RESIZED_LOOKS = 3

/** What the service remembers about a game for as long as it is open. */
interface Launch {
  processId?: number
  game?: GameId
  /** The player stopped the recording, so the game is left alone until its next launch. */
  isStopped: boolean
  hasStarted: boolean
  failures: number
  retryAt: number
}

/** Watches for games and records them from start to end, one at a time. */
export class RecordingService {
  private readonly options: ServiceOptions
  private timers: NodeJS.Timeout[] = []
  private looking: Promise<void> | undefined
  /** The games that were open at the last look, recorded or not. */
  private open: RunningGame[] = []
  private launch: Launch = newLaunch()
  private isStarting = false
  private current:
    | {
        recording: LiveRecording
        window: GameWindow
        isCropped: boolean
        /** When the player last did something in the game, in milliseconds since 1970. */
        activeAt: number
        /** For how many looks the window has been gone. */
        misses: number
        /** For how many looks it has had another size. */
        resized: number
      }
    | undefined
  private readonly saving = new Set<Promise<void>>()
  private storageCheckAt = 0
  private problem: string | undefined

  constructor(options: ServiceOptions) {
    this.options = options
  }

  start(): void {
    let lastIdle = 0
    const wake = () => {
      if (!this.current?.recording.isPaused) return
      const idle = this.options.idleTime()
      if (idle < lastIdle && lastIdle > WAKE_AFTER) this.look()
      lastIdle = idle
    }
    this.timers = [setInterval(() => this.look(), LOOK_INTERVAL), setInterval(wake, WAKE_INTERVAL)]
    this.look()
  }

  /** Stops watching, and waits until everything is safely in the library. */
  async shutDown(): Promise<void> {
    for (const timer of this.timers) clearInterval(timer)
    await this.looking
    this.finish()
    await Promise.all(this.saving)
  }

  stopRecording(): void {
    this.launch.isStopped = true
    this.finish()
  }

  resumeRecording(): void {
    this.launch = { ...this.launch, isStopped: false, failures: 0, retryAt: 0 }
    this.look()
  }

  /** Makes a clip of the last seconds, and tells of which ones. There may be nothing to clip. */
  clipNow(): { game: GameId; window: GameWindow; seconds: number } | undefined {
    if (!this.current || this.current.recording.isPaused) return undefined
    const { recording, window } = this.current
    const seconds = recording.clipLastSeconds(this.options.settings().clipHotkeySeconds)
    return { game: recording.game, window, seconds }
  }

  get status(): RecorderStatus {
    const { problem, current, launch } = this
    if (current) {
      const { game, since, isPaused, clipCount: clips } = current.recording
      if (isPaused) return { state: 'paused', game, problem }
      const events = Object.fromEntries(countEvents(current.recording.events))
      return { state: 'recording', game, since, events, clips, problem }
    }
    if (launch.game && this.isStarting) return { state: 'starting', game: launch.game, problem }
    if (launch.game && launch.isStopped) return { state: 'stopped', game: launch.game, problem }
    return { state: this.saving.size > 0 ? 'saving' : 'waiting', problem }
  }

  isOpen(game: GameId): boolean {
    return this.open.some((running) => running.game === game)
  }

  /** Whether a game is open, recorded or not, or its last clips are being made. */
  get isBusy(): boolean {
    return this.launch.game !== undefined || this.saving.size > 0
  }

  private look(): void {
    this.looking ??= this.followGame()
      .catch((error) => this.warn("Couldn't check for running games", error))
      .finally(() => {
        this.looking = undefined
      })
  }

  private async followGame(): Promise<void> {
    const games = this.options.findGames()
    const known = this.open.map(({ processId }) => processId)
    const launched = games.filter(({ processId }) => !known.includes(processId))
    this.open = games
    for (const { game } of launched) this.options.onLaunched(game)

    const running = this.choose(games)
    if (running?.processId !== this.launch.processId) {
      this.launch = newLaunch(running)
      if (running) this.problem = undefined
      this.options.onStatus()
    }
    if (this.current && this.hasEnded(this.current, running)) this.finish()
    if (this.current && running) await this.followPlayer(this.current, running)
    if (this.current && Date.now() >= this.storageCheckAt) await this.checkStorage()
    if (!this.current && running?.window && !running.window.isMinimized) {
      await this.record(running, running.window)
    }
  }

  /** Picks the game to follow: one that should be recorded, and rather the same as before. */
  private choose(games: RunningGame[]): RunningGame | undefined {
    const wanted = games.filter(({ game }) => this.options.settings().games[game]?.record)
    const isSame = ({ processId }: RunningGame) => processId === this.launch.processId
    return wanted.find(isSame) ?? wanted[0] ?? games.find(isSame) ?? games[0]
  }

  /**
   * Whether the recorded window is gone, or the player has removed the game. While a game
   * changes its mode, its window can be hidden briefly.
   */
  private hasEnded(current: NonNullable<typeof this.current>, running?: RunningGame): boolean {
    if (!this.options.settings().games[current.recording.game]) return true
    const window = running?.window
    const isThere = window?.handle === current.window.handle
    current.misses = isThere ? 0 : current.misses + 1
    // The sides are cut off by the size from the start, so a new one needs a new recording. But
    // a game can also have another size for as long as the player is in another window.
    const { width, height } = current.window.size
    const hasSize = window?.size.width === width && window.size.height === height
    const isResized = isThere && window?.isActive && !window.isMinimized && !hasSize
    current.resized = isResized ? current.resized + 1 : 0
    if (current.isCropped && current.resized >= RESIZED_LOOKS) return true
    return !running || current.misses >= 2
  }

  /** Pauses the recording while the player is away, and goes on when they are back. */
  private async followPlayer(
    current: NonNullable<typeof this.current>,
    { processId, window }: RunningGame,
  ): Promise<void> {
    const { chooseSound, idleTime, idleAfter = IDLE_AFTER } = this.options
    const { recording } = current
    // What the player does in other windows doesn't count.
    if (window?.isActive) {
      current.activeAt = Math.max(current.activeAt, Date.now() - idleTime() * 1000)
    }
    const activeAt = Math.max(current.activeAt, recording.lastEventAt)
    const { pauseWhenIdle } = this.options.settings().games[recording.game] ?? {}
    const isAway = pauseWhenIdle && Date.now() - activeAt >= idleAfter * 1000
    if (isAway && !recording.isPaused) return recording.pause(activeAt)
    if (isAway || !recording.isPaused || !window || window.isMinimized) return
    // The game may not have its size back yet, see `hasEnded`.
    if (current.isCropped && current.resized > 0) return

    const { launch } = this
    try {
      await recording.resume(chooseSound(processId))
    } catch (error) {
      this.finish()
      this.countFailure(launch, error)
    }
  }

  private async record({ game, processId }: RunningGame, window: GameWindow): Promise<void> {
    const { chooseSource, chooseSound, loadPack, tools } = this.options
    const { onBlind, onProblem, onStatus, onStarted, onClipSaved } = this.options
    const { launch } = this
    const settings = this.options.settings()
    const rules = settings.games[game]
    if (launch.isStopped || Date.now() < launch.retryAt || !rules?.record) return

    this.isStarting = true
    onStatus()
    try {
      const [found, pack] = await Promise.all([tools(), loadPack(game)])
      if ((await freeSpace(found.library.folder)) < FREE_SPACE) {
        launch.retryAt = Date.now() + 60_000
        this.warn('Not enough disk space. Free up at least 2 GB to record.')
        return
      }
      found.log?.(`Recording ${GAMES[game].name}, ${window.size.width}x${window.size.height}`)
      const recording = await LiveRecording.start(
        game,
        chooseSource(window, { ...settings, cropSides: rules.cropSides }, launch.failures),
        {
          ...found,
          // By the third attempt the graphics card may be to blame.
          ...(launch.failures >= 2 && { scaler: 'cpu', encoder: SOFTWARE_ENCODER }),
          pack,
          settings,
          sound: chooseSound(processId),
          rules: () => this.options.settings().games[game] ?? rules,
          onChange: onStatus,
          onClipSaved,
          onBlind: (error) => onBlind(game, error),
          onProblem,
        },
      )
      const activeAt = Date.now()
      const counts = { misses: 0, resized: 0 }
      this.current = { recording, window, isCropped: rules.cropSides, activeAt, ...counts }
      this.problem = undefined
      if (!launch.hasStarted) onStarted(game, window)
      launch.hasStarted = true
      recording.ended.then(({ log }) => {
        if (this.current?.recording !== recording) return
        this.finish()
        if (Date.now() - recording.startedAt < EARLY_END) this.countFailure(launch, log)
      })
      if (launch.isStopped) this.finish()
    } catch (error) {
      this.countFailure(launch, error)
    } finally {
      this.isStarting = false
      onStatus()
    }
  }

  private countFailure(launch: Launch, reason: unknown): void {
    launch.failures++
    launch.retryAt = Date.now() + Math.min(60_000, 3000 * launch.failures)
    // Once can happen, for example when the game has just closed its window.
    if (launch.failures > 1) this.warn("Couldn't record your game", reason)
  }

  /** Lets the recording complete in the background, so that a new one can start right away. */
  private finish(): void {
    const recording = this.current?.recording
    if (!recording) return
    this.current = undefined
    const saving = recording
      .finish()
      .then(this.options.onFinished)
      .catch((error) => this.warn("Couldn't save your last recording", error))
      .finally(() => {
        this.saving.delete(saving)
        this.options.onStatus()
      })
    this.saving.add(saving)
    this.options.onStatus()
  }

  /** Makes room while the recording grows, and stops it before the disk is full. */
  private async checkStorage(): Promise<void> {
    this.storageCheckAt = Date.now() + STORAGE_INTERVAL
    const { library } = await this.options.tools()
    const recording = this.current?.recording
    if (recording) await library.measure(recording.videoId, recording.files)
    if ((await freeSpace(library.folder)) >= FREE_SPACE / 2) return
    this.stopRecording()
    this.warn('Recording stopped because your disk is almost full')
  }

  /** Shows a problem until it is solved or a game is launched. */
  private warn(message: string, error?: unknown): void {
    if (this.problem === message) return
    this.problem = message
    this.options.onProblem(message, error)
    this.options.onStatus()
  }
}

function newLaunch(running?: RunningGame): Launch {
  const { processId, game } = running ?? {}
  return { processId, game, isStopped: false, hasStarted: false, failures: 0, retryAt: 0 }
}

async function freeSpace(folder: string): Promise<number> {
  const { bavail, bsize } = await statfs(folder)
  return bavail * bsize
}
