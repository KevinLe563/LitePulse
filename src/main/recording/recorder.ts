import { type ChildProcessByStdio, spawn } from 'node:child_process'
import { once } from 'node:events'
import { type AddressInfo, createServer, type Server, type Socket } from 'node:net'
import { constants, setPriority } from 'node:os'
import type { Readable, Writable } from 'node:stream'
import { now } from '../clock.ts'
import {
  AUDIO_RATE,
  type CaptureOptions,
  CLOCK_PIPE,
  captureArgs,
  lookSize,
  readFrameTimes,
  readTime,
  type Size,
} from '../ffmpeg/capture.ts'
import { FfmpegError, lastLines } from '../ffmpeg/ffmpeg.ts'
import type { RgbImage } from '../games/detector.ts'
import { SoundMixer } from './audioTimeline.ts'

/** Starts to listen, and returns a function to stop that. */
export type SoundSource = (onSound: OnSound) => () => void

/**
 * Gets stereo 16-bit sound at 48 kHz.
 *
 * @param input Where it comes from. Everything is mixed into one track.
 * @param heardAt When it began, in seconds by the clock of `now()`.
 */
export type OnSound = (input: string, pcm: Int16Array, heardAt: number) => void

export interface RecorderOptions {
  ffmpegPath: string
  capture: Omit<CaptureOptions, 'audioPort'>
  sound?: SoundSource
  /**
   * Gets a part of the picture every now and then, the time of the video that it shows, and
   * the time that it is now. It can come in late when the computer is busy.
   */
  onLook: (image: RgbImage, time: number, now: number) => void
  /** Hears about freezes in the picture, to find out where they come from. */
  log?: (message: string) => void
}

/** How long to wait for the first picture. A game that is minimised gives none. */
const START_TIMEOUT = 12_000
/** How long FFmpeg gets to finish the file. */
const STOP_TIMEOUT = 10_000
/** A gap in the picture that a player would call a freeze, in seconds. */
const FREEZE = 0.5
/** A game that is always slow has long gaps too, so a freeze has to be this much longer. */
const UNUSUAL = 3
/** With a longer gap, the game was most likely minimised or loading. */
const MAX_FREEZE = 5
/** Enough to see what is going on. */
const MAX_FREEZES = 20
/** How often to check whether the app itself is held up, in seconds. */
const PAUSE_CHECK = 0.25
/** How many of these checks count, which has to be longer than a freeze. */
const PAUSE_MEMORY = 30
/** Sound is sent to FFmpeg in pieces of 40 ms. */
const SOUND_PIECE = 0.04 * AUDIO_RATE

export interface RecordingEnd {
  /** False when recording ended by itself, because the game's window closed or something broke. */
  wasStopped: boolean
  /** Whether FFmpeg got to finish the file. If not, the file needs a repair. */
  isComplete: boolean
  log: string
}

/** Records one video, with FFmpeg doing the capture and the encoding. */
export class Recorder {
  /** Resolves once the file is closed. */
  readonly ended: Promise<RecordingEnd>

  private readonly process: ChildProcessByStdio<Writable, Readable, Readable>
  private readonly server: Server | undefined
  private readonly sound: SoundSource | undefined
  private readonly started = Promise.withResolvers<void>()
  /**
   * When the first frame was captured, in seconds by the clock of `now()`.
   * This becomes more exact with every frame that FFmpeg reports.
   */
  private startTime = Number.POSITIVE_INFINITY
  private wasStopped = false
  private log = ''
  /** By how much the app was late each time that it had something to do lately, in seconds. */
  private pauses: number[] = []

  /** Resolves when the first picture is in, and rejects if none comes. */
  static async start(options: RecorderOptions): Promise<Recorder> {
    const server = options.sound && createServer()
    if (server) await once(server.listen(0, '127.0.0.1'), 'listening')
    const recorder = new Recorder(options, server)

    const timer = setTimeout(() => recorder.process.kill(), START_TIMEOUT)
    const end = await Promise.race([recorder.started.promise, recorder.ended])
    clearTimeout(timer)
    if (end) throw new FfmpegError(lastLines(end.log) || 'The game did not show a picture.')
    return recorder
  }

  private constructor(options: RecorderOptions, server: Server | undefined) {
    this.sound = options.sound
    this.server = server
    const audioPort = (server?.address() as AddressInfo | undefined)?.port
    const args = captureArgs({ ...options.capture, audioPort })
    this.process = spawn(options.ffmpegPath, args, {
      // The last one is `CLOCK_PIPE`.
      stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
      windowsHide: true,
    }) as typeof this.process
    preferOverGame(this.process.pid)

    this.process.stderr.setEncoding('utf8').on('data', (text: string) => {
      this.log = (this.log + text).slice(-20_000)
    })
    // FFmpeg may be gone by the time it is told to stop.
    this.process.stdin.on('error', () => {})
    this.readClock(options.log)
    const { source, view } = options.capture
    this.readLooks(lookSize(source.capture, view), options.onLook)

    const stopSound = this.sendSound(options.capture.fps)
    const watch = this.watchForPauses()
    this.ended = new Promise((resolve) => {
      const end = (code: number | null) => {
        stopSound()
        clearInterval(watch)
        resolve({ wasStopped: this.wasStopped, isComplete: code === 0, log: this.log })
      }
      this.process.on('close', end)
      this.process.on('error', (error) => {
        this.log += error.message
        end(null)
      })
    })
  }

  /** When the video began, by the clock of `now()`. On a busy computer, this is too late at first. */
  get startedAt(): number {
    return this.startTime
  }

  /** Seconds of video so far. */
  get time(): number {
    return Math.max(0, now() - this.startTime)
  }

  /** Finishes the file. */
  async stop(): Promise<void> {
    this.wasStopped = true
    this.process.stdin.write('q')
    const timer = setTimeout(() => this.process.kill(), STOP_TIMEOUT)
    await this.ended
    clearTimeout(timer)
  }

  /** A report can be late when the computer is busy, but never early. */
  private readClock(log: RecorderOptions['log']): void {
    const clock = this.process.stdio[CLOCK_PIPE] as Readable
    let last = 0
    let lastGap = 0
    let freezes = 0
    clock.setEncoding('latin1').on('data', (report: string) => {
      const arrival = now()
      for (const time of readFrameTimes(report)) {
        this.startTime = Math.min(this.startTime, arrival - time)
        const gap = time - last
        const isFreeze = gap > FREEZE && gap > UNUSUAL * lastGap && gap < MAX_FREEZE
        if (isFreeze && ++freezes <= MAX_FREEZES) {
          const held = this.longestPause.toFixed(1)
          log?.(
            `No picture for ${gap.toFixed(1)} s, ${last.toFixed(1)} s into the recording. LitePulse was held up for ${held} s.`,
          )
        }
        last = time
        lastGap = gap
      }
    })
  }

  /** For how long the app couldn't do anything lately, in seconds. */
  private get longestPause(): number {
    return Math.max(0, ...this.pauses)
  }

  private watchForPauses(): NodeJS.Timeout {
    let last = now()
    return setInterval(() => {
      const time = now()
      this.pauses = [...this.pauses, time - last - PAUSE_CHECK].slice(-PAUSE_MEMORY)
      last = time
    }, PAUSE_CHECK * 1000)
  }

  private readLooks({ width, height }: Size, onLook: RecorderOptions['onLook']): void {
    const size = width * height * 3
    const buffer = Buffer.alloc(size + width * 3)
    const image = { width, height, data: buffer.subarray(0, size) }
    let filled = 0
    this.process.stdout.on('data', (chunk: Buffer) => {
      while (chunk.length > 0) {
        const copied = chunk.copy(buffer, filled)
        chunk = chunk.subarray(copied)
        filled += copied
        if (filled < buffer.length) return
        filled = 0
        this.started.resolve()
        const time = readTime(buffer.subarray(size))
        onLook(image, time, Math.max(time, this.time))
      }
    })
  }

  private sendSound(fps: number): () => void {
    const { server, sound } = this
    if (!server || !sound) return () => {}

    let socket: Socket | undefined
    const mixer = new SoundMixer()
    const send = () => {
      if (this.startTime === Number.POSITIVE_INFINITY) return
      while (socket && !socket.writableNeedDrain) {
        const pcm = mixer.take(SOUND_PIECE, this.time)
        if (!pcm) return
        socket.write(new Uint8Array(pcm.buffer))
      }
    }
    server.on('connection', (connection) => {
      socket = connection.on('drain', send).on('error', () => {})
    })
    // Whatever happens in the game shows up in the next frame. On average, that is half a
    // frame later.
    const delay = 0.5 / fps
    const stopListening = sound((input, pcm, heardAt) => {
      mixer.add(input, pcm, heardAt - this.startTime + delay)
      send()
    })
    // Keeps the track going with silence while nothing is heard. After the app was held up,
    // the sound that has come in meanwhile goes first.
    const timer = setInterval(() => setImmediate(send), 200)

    return () => {
      stopListening()
      clearInterval(timer)
      socket?.destroy()
      server.close()
    }
  }
}

/** Games keep every processor core busy, and a late capture means lost frames. */
function preferOverGame(pid: number | undefined): void {
  try {
    if (pid) setPriority(pid, constants.priority.PRIORITY_ABOVE_NORMAL)
  } catch {
    // Recording works without it.
  }
}
