import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { LivePlanner } from '../../shared/clips.ts'
import {
  describeEvents,
  eventsBetween,
  eventsInParts,
  type GameEvent,
} from '../../shared/events.ts'
import { GAMES, type GameId } from '../../shared/games.ts'
import type { Segment, Video } from '../../shared/library.ts'
import type { GameSettings, Settings } from '../../shared/settings.ts'
import { now as clock } from '../clock.ts'
import type { CaptureSource } from '../ffmpeg/capture.ts'
import { copyPart, joinFiles } from '../ffmpeg/edit.ts'
import type { Encoder } from '../ffmpeg/encoders.ts'
import type { Ffmpeg } from '../ffmpeg/ffmpeg.ts'
import type { Scaler } from '../ffmpeg/scalers.ts'
import type { EventDetector, GamePack, RgbImage } from '../games/detector.ts'
import type { Library } from '../library/library.ts'
import { Recorder, type RecordingEnd, type SoundSource } from './recorder.ts'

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

/**
 * One of the files of a recording, which gets a new one after each pause. All times are in
 * seconds since the recording began, and go on during a pause.
 */
interface Part {
  file: string
  /** Not known before the first picture. */
  start: number
  /** Left out while it is being recorded. */
  end: number | undefined
  /** Where the player has left. What comes later isn't kept. */
  keptUntil?: number
}

/** How much is kept after the player has left, in seconds. */
const AFTER_LEAVING = 5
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
  /** Pausing and going on take a moment, and only one of them can happen at a time. */
  private changing: Promise<unknown> = Promise.resolve()
  private readonly whenEnded = Promise.withResolvers<RecordingEnd>()
  private readonly parts: Part[] = []
  private isStopped = false
  private isComplete = true
  /** When the recording began, by the clock of `now()`. Known for certain after the first part. */
  private beganAt: number | undefined
  private readonly source: CaptureSource
  private recorder!: Recorder
  private video!: Video

  static async start(game: GameId, source: CaptureSource, tools: RecordingTools) {
    const recording = new LiveRecording(game, source, tools)
    await recording.begin()
    return recording
  }

  private constructor(game: GameId, source: CaptureSource, tools: RecordingTools) {
    this.game = game
    this.source = source
    this.tools = tools
    this.detector = tools.pack.createDetector()
  }

  /** Resolves when the recorder stops, whether it was told to or not. A pause doesn't count. */
  get ended(): Promise<RecordingEnd> {
    return this.whenEnded.promise
  }

  /** Whether nothing is recorded because the player is away. */
  get isPaused(): boolean {
    return this.isStopped
  }

  /** When the first frame was recorded, in milliseconds since 1970. */
  get startedAt(): number {
    return this.video.createdAt
  }

  /** The same, but as if the time that isn't kept had never been there. */
  get since(): number {
    const lost = this.parts.reduce(
      (sum, { start }, i) => sum + start - (i > 0 ? keptEnd(this.parts[i - 1]) : 0),
      0,
    )
    return this.startedAt + lost * 1000
  }

  /** When something happened in the game for the last time, in milliseconds since 1970. */
  get lastEventAt(): number {
    return this.startedAt + (this.events.at(-1)?.time ?? 0) * 1000
  }

  /** All that it has written so far, inside the library folder. */
  get files(): string[] {
    return this.parts.map(({ file }) => file)
  }

  get videoId(): string {
    return this.video.id
  }

  get clipCount(): number {
    return this.clips.length
  }

  /** Makes a clip of what just happened. Returns its length, because there may be less of it. */
  clipLastSeconds(seconds: number): number {
    const { start: first } = this.part
    const end = first + this.recorder.time
    const start = Math.max(first, end - seconds)
    this.requested.push({ start, end })
    this.addEvents([{ kind: 'bookmark', time: end }])
    return end - start
  }

  /** Stops recording, makes the last clips and puts the recording in the library. */
  finish(): Promise<RecordingResult> {
    this.finishing ??= this.change(() => this.end())
    return this.finishing
  }

  /** @param leftAt When the player has left, in milliseconds since 1970. */
  pause(leftAt: number): Promise<void> {
    return this.change(async () => {
      this.isStopped = true
      this.tools.onChange()
      const { part } = this
      await this.closePart(part)
      const left = (leftAt - this.startedAt) / 1000 + AFTER_LEAVING
      part.keptUntil = Math.min(Math.max(left, part.start + 1), part.end ?? left)
    })
  }

  /** Goes on after a pause. If that fails, the recording can still be finished. */
  resume(sound: SoundSource | undefined): Promise<void> {
    return this.change(async () => {
      await this.record(sound)
      this.isStopped = false
      this.tools.onChange()
    })
  }

  private change<Result>(work: () => Promise<Result>): Promise<Result> {
    const result = this.changing.then(work)
    this.changing = result.catch(() => {})
    return result
  }

  private get part(): Part {
    return this.parts[this.parts.length - 1]
  }

  /** Starts a new file. */
  private async record(sound: SoundSource | undefined): Promise<void> {
    const { source, tools } = this
    const { ffmpeg, scaler, encoder, library, pack, settings, log } = tools
    const { fps, quality } = settings
    const { view, looksPerSecond } = pack
    const file = library.newFile('recording', `${GAMES[this.game].name} ${timestamp(Date.now())}`)
    const path = join(library.folder, file)
    const part: Part = { file, start: Number.NaN, end: undefined }
    const before = this.part
    // During a pause, the time goes on by the computer's clock.
    const begin = (startedAt: number) =>
      before ? Math.max(before.end ?? 0, startedAt - (this.beganAt ?? startedAt)) : 0
    try {
      this.recorder = await Recorder.start({
        ffmpegPath: ffmpeg.path,
        capture: { source, scaler, encoder, fps, quality, view, looksPerSecond, file: path },
        sound,
        onLook: (image, time, now) => {
          if (Number.isNaN(part.start)) {
            part.start = begin(clock() - now)
            this.parts.push(part)
          }
          this.look(image, part.start + time, part.start + now)
        },
        log,
      })
    } catch (error) {
      await rm(path, { force: true })
      throw error
    }
    this.recorder.ended.then((end) => {
      if (!this.isStopped) this.whenEnded.resolve(end)
    })
  }

  private async closePart(part: Part): Promise<void> {
    const { ffmpeg, library } = this.tools
    await this.recorder.stop()
    this.beganAt ??= this.recorder.startedAt
    const { isComplete } = await this.recorder.ended
    this.isComplete &&= isComplete
    const { duration } = await ffmpeg.probe(join(library.folder, part.file))
    part.end = part.start + duration
  }

  private async begin(): Promise<void> {
    try {
      await this.record(this.tools.sound)
      this.video = await this.tools.library.add({
        kind: 'recording',
        file: this.part.file,
        title: GAMES[this.game].name,
        game: this.game,
        createdAt: Date.now() - this.recorder.time * 1000,
        duration: 0,
        events: this.events,
        unfinished: true,
      })
    } catch (error) {
      await this.recorder?.stop()
      this.findEvents(() => this.detector.flush())
      for (const file of this.files)
        await rm(join(this.tools.library.folder, file), { force: true })
      throw error
    }
  }

  /**
   * What happens in the first file. After a crash, that is what's left of the recording, and
   * the other files become recordings of their own.
   */
  private get firstEvents(): GameEvent[] {
    const [first] = this.parts
    return eventsBetween(this.events, 0, first?.end ?? Number.POSITIVE_INFINITY)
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
    this.tools.library.update(this.video?.id, { events: this.firstEvents }).catch(() => {})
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
      const source = this.partWith(plan)
      if (!source) continue
      const end = Math.min(plan.end, source.end ?? videoEnd)
      const part = { start: Math.max(plan.start, source.start), end }
      this.cutting = this.cutting
        .then(() => this.cutClip(part, source))
        .then((clip) => {
          if (requested.includes(plan)) this.tools.onClipSaved(clip)
        })
        .catch((error) => {
          this.hasLostClips = true
          this.tools.onProblem("Couldn't save a clip", error)
        })
    }
  }

  /** The file that shows the most of something. */
  private partWith({ start, end }: Segment): Part | undefined {
    const seen = (part: Part) =>
      Math.min(end, part.end ?? Number.POSITIVE_INFINITY) - Math.max(start, part.start)
    const [best] = this.parts.toSorted((a, b) => seen(b) - seen(a))
    return best && seen(best) > 0 ? best : undefined
  }

  private async cutClip(plan: Segment, source: Part): Promise<Video> {
    const { ffmpeg, library, onChange } = this.tools
    const { game } = this
    const createdAt = this.video.createdAt + plan.start * 1000
    const name = `${GAMES[game].name} ${timestamp(createdAt)}`
    const file = library.newFile('clip', `${name} ${describeEvents(this.eventsIn(plan), game)}`)
    const target = join(library.folder, file)
    const inFile = { start: plan.start - source.start, end: plan.end - source.start }
    const copied = await copyPart(ffmpeg, join(library.folder, source.file), inFile, target)
    const part = { start: copied.start + source.start, end: copied.end + source.start }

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
    const { library, rules } = this.tools
    if (!this.isStopped) await this.closePart(this.part)
    const { end = 0 } = this.part
    // The game may have gone on for a moment without the recorder.
    this.findEvents(() => this.detector.flush().filter(({ time }) => time <= end))
    await library.update(this.video.id, { events: this.firstEvents })
    this.cutReadyClips(Number.POSITIVE_INFINITY, end)
    await this.cutting

    const duration = this.parts.reduce((sum, part) => sum + keptEnd(part) - part.start, 0)
    const isWorthKeeping = duration >= MIN_LENGTH || this.events.length > 0
    const isWanted = rules().keepRecording || this.hasLostClips
    const isKept = isWorthKeeping && isWanted
    if (isKept) {
      const isJoined = await this.leaveOutPauses()
      await library.finish(this.video.id, { needsRepair: !isJoined && !this.isComplete })
    } else {
      await this.deleteOtherFiles()
      await library.remove(this.video.id)
    }
    return { game: this.game, duration, clips: this.clipCount, isKept }
  }

  /** Makes one file of all parts. Returns whether that was necessary, and worked. */
  private async leaveOutPauses(): Promise<boolean> {
    const { ffmpeg, library, onProblem } = this.tools
    const { parts, video, events } = this
    if (parts.every((part) => part.keptUntil === undefined)) return false
    const kept = parts.map((part) => ({ start: part.start, end: keptEnd(part) }))
    const files = parts.map(({ file }, i) => ({
      path: join(library.folder, file),
      length: kept[i].end - kept[i].start,
    }))
    try {
      await joinFiles(ffmpeg, files, library.pathOf(video))
      await library.update(video.id, { events: eventsInParts(events, kept) })
      await this.deleteOtherFiles()
      return true
    } catch (error) {
      onProblem("Couldn't join your last recording, so it's in several parts", error)
      for (const { file, start, end = start } of parts.slice(1)) {
        await library.add({
          ...{ kind: 'recording', file, title: video.title, game: this.game },
          createdAt: this.startedAt + start * 1000,
          duration: end - start,
          events: eventsBetween(events, start, end),
        })
      }
      return false
    }
  }

  private async deleteOtherFiles(): Promise<void> {
    const { folder } = this.tools.library
    for (const file of this.files.slice(1)) await rm(join(folder, file), { force: true })
  }
}

const keptEnd = ({ start, end = start, keptUntil = end }: Part) => keptUntil

/** Local time in a form that sorts well and is allowed in file names: "2026-01-31 20-15-04". */
function timestamp(time: number): string {
  const date = new Date(time)
  const two = (value: number) => `${value}`.padStart(2, '0')
  const day = [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-')
  return `${day} ${[date.getHours(), date.getMinutes(), date.getSeconds()].map(two).join('-')}`
}
