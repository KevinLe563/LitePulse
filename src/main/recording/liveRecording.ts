import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { LivePlanner } from '../../shared/clips.ts'
import { describeEvents, eventsBetween, type GameEvent } from '../../shared/events.ts'
import { GAMES, type GameId } from '../../shared/games.ts'
import type { Segment, Video } from '../../shared/library.ts'
import type { GameSettings, Settings } from '../../shared/settings.ts'
import type { CaptureSource } from '../ffmpeg/capture.ts'
import { copyPart } from '../ffmpeg/edit.ts'
import type { Encoder } from '../ffmpeg/encoders.ts'
import type { Ffmpeg } from '../ffmpeg/ffmpeg.ts'
import type { Scaler } from '../ffmpeg/scalers.ts'
import type { EventDetector, GamePack, RgbImage } from '../games/detector.ts'
import type { Library } from '../library/library.ts'
import { Recorder, type SoundSource } from './recorder.ts'

export interface RecordingTools {
  ffmpeg: Ffmpeg
  scaler: Scaler
  encoder: Encoder
  library: Library
  pack: GamePack
  settings: Pick<Settings, 'fps' | 'quality'>
  /** What to do in this game. The player can change that during the recording. */
  rules: () => GameSettings
  sound?: SoundSource
  /** Called when a clip has been saved or an event has been spotted. */
  onChange: () => void
  /** Called when a clip that the player asked for has been saved. */
  onClipSaved: (clip: Video) => void
  /** Called once when there is no way to tell what happens in the game. */
  onBlind: (error: unknown) => void
  onProblem: (message: string, error: unknown) => void
  log?: (message: string) => void
}

export interface RecordingResult {
  game: GameId
  /** Seconds. */
  duration: number
  clips: number
  /** Whether the full recording went into the library, and not only its clips. */
  isKept: boolean
}

interface SavedClip {
  id: string
  /** The part of the recording that it shows. */
  part: Segment
  /** The title that LitePulse has given it. */
  title: string
}

/** A shorter recording in which nothing happened is not worth keeping. */
const MIN_LENGTH = 20

/** A recording in progress. It spots events, and cuts clips while the file still grows. */
export class LiveRecording {
  readonly game: GameId
  events: GameEvent[] = []

  private readonly tools: RecordingTools
  private readonly detector: EventDetector
  private readonly planner = new LivePlanner()
  /** Parts that the player asked for, waiting until everything in them is known. */
  private requested: Segment[] = []
  private readonly clips: SavedClip[] = []
  /** Clips are cut one at a time, to leave the disk to the game. */
  private cutting: Promise<void> = Promise.resolve()
  private hasLostClips = false
  private isDetectorBroken = false
  private finishing: Promise<RecordingResult> | undefined
  private recorder!: Recorder
  private video!: Video

  static async start(game: GameId, source: CaptureSource, tools: RecordingTools) {
    const recording = new LiveRecording(game, tools)
    await recording.begin(source)
    return recording
  }

  private constructor(game: GameId, tools: RecordingTools) {
    this.game = game
    this.tools = tools
    this.detector = tools.pack.createDetector()
  }

  /** Resolves when the recorder stops, whether it was told to or not. */
  get ended() {
    return this.recorder.ended
  }

  /** When the first frame was recorded, in milliseconds since 1970. */
  get startedAt(): number {
    return this.video.createdAt
  }

  get videoId(): string {
    return this.video.id
  }

  get clipCount(): number {
    return this.clips.length
  }

  /** Makes a clip of what just happened. Returns its length, because there may be less of it. */
  clipLastSeconds(seconds: number): number {
    const end = this.recorder.time
    const start = Math.max(0, end - seconds)
    this.requested.push({ start, end })
    this.addEvents([{ kind: 'bookmark', time: end }])
    return end - start
  }

  /** Stops recording, makes the last clips and puts the recording in the library. */
  finish(): Promise<RecordingResult> {
    this.finishing ??= this.end()
    return this.finishing
  }

  private async begin(source: CaptureSource): Promise<void> {
    const { ffmpeg, scaler, encoder, library, pack, settings, sound, log } = this.tools
    const { fps, quality } = settings
    const { view, looksPerSecond } = pack
    const name = GAMES[this.game].name
    const file = library.newFile('recording', `${name} ${timestamp(Date.now())}`)
    const path = join(library.folder, file)

    try {
      this.recorder = await Recorder.start({
        ffmpegPath: ffmpeg.path,
        capture: { source, scaler, encoder, fps, quality, view, looksPerSecond, file: path },
        sound,
        onLook: (image, time, now) => this.look(image, time, now),
        log,
      })
      this.video = await library.add({
        kind: 'recording',
        file,
        title: name,
        game: this.game,
        createdAt: Date.now() - this.recorder.time * 1000,
        duration: 0,
        events: this.events,
        unfinished: true,
      })
    } catch (error) {
      await this.recorder?.stop()
      this.findEvents(() => this.detector.flush())
      await rm(path, { force: true })
      throw error
    }
  }

  private look(image: RgbImage, time: number, now: number): void {
    this.findEvents(() => this.detector.look(image, time, now))
    const { undecidedSince = time } = this.detector
    this.cutReadyClips(Math.min(undecidedSince, time - this.tools.pack.reportDelay))
  }

  /** An update of a game can break its detector. The recording is still worth keeping. */
  private findEvents(find: () => GameEvent[]): void {
    try {
      this.addEvents(find())
    } catch (error) {
      if (this.isDetectorBroken) return
      this.isDetectorBroken = true
      this.tools.onBlind(error)
    }
  }

  private addEvents(events: GameEvent[]): void {
    if (events.length === 0) return
    this.events = [...this.events, ...events].sort((a, b) => a.time - b.time)
    this.planner.add(events)
    // Saved right away, so that a crash doesn't lose them.
    this.tools.library.update(this.video?.id, { events: this.events }).catch(() => {})
    for (const clip of this.clips) this.refresh(clip)
    this.tools.onChange()
  }

  /** Some events only become known after there is a clip of them, such as at the end of a match. */
  private refresh(clip: SavedClip): void {
    const { library } = this.tools
    const video = library.get(clip.id)
    const events = this.eventsIn(clip.part)
    if (!video || video.events.length === events.length) return
    const isRenamed = video.title !== clip.title
    clip.title = describeEvents(events, this.game)
    const title = isRenamed ? video.title : clip.title
    library.update(clip.id, { events, title }).catch(() => {})
  }

  /** What happens in a part of the recording. The marks of the clip hotkey don't count. */
  private eventsIn({ start, end }: Segment): GameEvent[] {
    const happened = this.events.filter((event) => event.kind !== 'bookmark')
    return eventsBetween(happened, start, end)
  }

  /** Cuts the clips that lie before the given time, up to which every event is known. */
  private cutReadyClips(knownUntil: number, videoEnd = Number.POSITIVE_INFINITY): void {
    const { autoClip } = this.tools.rules()
    const isReady = (part: Segment) => part.end < knownUntil
    const requested = this.requested.filter(isReady)
    this.requested = this.requested.filter((part) => !isReady(part))

    for (const plan of [...this.planner.take(knownUntil, autoClip), ...requested]) {
      const part = { start: plan.start, end: Math.min(plan.end, videoEnd) }
      this.cutting = this.cutting
        .then(() => this.cutClip(part))
        .then((clip) => {
          if (requested.includes(plan)) this.tools.onClipSaved(clip)
        })
        .catch((error) => {
          this.hasLostClips = true
          this.tools.onProblem("Couldn't save a clip", error)
        })
    }
  }

  private async cutClip(plan: Segment): Promise<Video> {
    const { ffmpeg, library, onChange } = this.tools
    const { game } = this
    const createdAt = this.video.createdAt + plan.start * 1000
    const name = `${GAMES[game].name} ${timestamp(createdAt)}`
    const file = library.newFile('clip', `${name} ${describeEvents(this.eventsIn(plan), game)}`)
    const target = join(library.folder, file)
    const part = await copyPart(ffmpeg, library.pathOf(this.video), plan, target)

    const events = this.eventsIn(part)
    const title = describeEvents(events, game)
    const details = { file, title, game, createdAt, duration: part.end - part.start, events }
    const video = await library.add({ kind: 'clip', ...details })
    const clip = { id: video.id, part, title }
    this.clips.push(clip)
    this.refresh(clip)
    onChange()
    return library.get(video.id) ?? video
  }

  private async end(): Promise<RecordingResult> {
    const { ffmpeg, library, rules } = this.tools
    await this.recorder.stop()
    const { isComplete } = await this.recorder.ended
    const { duration } = await ffmpeg.probe(library.pathOf(this.video))
    // The game may have gone on for a moment without the recorder.
    this.findEvents(() => this.detector.flush().filter(({ time }) => time <= duration))
    await library.update(this.video.id, { events: this.events })
    this.cutReadyClips(Number.POSITIVE_INFINITY, duration)
    await this.cutting

    const isWorthKeeping = duration >= MIN_LENGTH || this.events.length > 0
    const isWanted = rules().keepRecording || this.hasLostClips
    const isKept = isWorthKeeping && isWanted
    if (isKept) await library.finish(this.video.id, { needsRepair: !isComplete })
    else await library.remove(this.video.id)
    return { game: this.game, duration, clips: this.clipCount, isKept }
  }
}

/** Local time in a form that sorts well and is allowed in file names: "2026-01-31 20-15-04". */
function timestamp(time: number): string {
  const date = new Date(time)
  const two = (value: number) => `${value}`.padStart(2, '0')
  const day = [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-')
  return `${day} ${[date.getHours(), date.getMinutes(), date.getSeconds()].map(two).join('-')}`
}
