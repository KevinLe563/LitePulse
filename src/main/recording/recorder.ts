import { type ChildProcessByStdio, spawn } from 'node:child_process'
import { once } from 'node:events'
import { type AddressInfo, createServer, type Server, type Socket } from 'node:net'
import { constants, setPriority } from 'node:os'
import type { Readable, Writable } from 'node:stream'
import {
  type CaptureOptions,
  captureArgs,
  lookSize,
  readTime,
  type Size,
} from '../ffmpeg/capture.ts'
import { FfmpegError, lastLines } from '../ffmpeg/ffmpeg.ts'
import type { RgbImage } from '../games/valorant/killFeed.ts'
import { AudioTimeline } from './audioTimeline.ts'

/** Something that hears stereo 16-bit sound at 48 kHz. Returns a function to stop listening. */
export type SoundSource = (onSound: (pcm: Buffer) => void) => () => void

export interface RecorderOptions {
  ffmpegPath: string
  capture: Omit<CaptureOptions, 'audioPort'>
  sound?: SoundSource
  /**
   * Gets the part of the picture with the kill feed a few times a second, and the time
   * of the video that it shows. It can come in late when the computer is busy.
   */
  onLook: (image: RgbImage, time: number) => void
}

/** How long to wait for the first picture. A game that is minimised gives none. */
const START_TIMEOUT = 12_000
/** How long FFmpeg gets to finish the file. */
const STOP_TIMEOUT = 10_000

const now = () => performance.now() / 1000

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
  /** When the video began, by this computer's clock. */
  private startTime: number | undefined
  /** The moment of the video that was looked at last, and when that was by the clock. */
  private lastLook: { time: number; arrival: number } | undefined
  private wasStopped = false
  private log = ''

  /** Resolves when the first picture is in, and rejects if none comes. */
  static async start(options: RecorderOptions): Promise<Recorder> {
    const server = options.sound && createServer()
    if (server) await once(server.listen(0, '127.0.0.1'), 'listening')
    const recorder = new Recorder(options, server)

    const timer = setTimeout(() => recorder.process.kill(), START_TIMEOUT)
    await Promise.race([recorder.started.promise, recorder.ended])
    clearTimeout(timer)
    if (recorder.startTime === undefined) {
      throw new FfmpegError(lastLines(recorder.log) || 'The game did not show a picture.')
    }
    return recorder
  }

  private constructor(options: RecorderOptions, server: Server | undefined) {
    this.sound = options.sound
    this.server = server
    const audioPort = (server?.address() as AddressInfo | undefined)?.port
    const args = captureArgs({ ...options.capture, audioPort })
    this.process = spawn(options.ffmpegPath, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    preferOverGame(this.process.pid)

    this.process.stderr.setEncoding('utf8').on('data', (text: string) => {
      this.log = (this.log + text).slice(-20_000)
    })
    // FFmpeg may be gone by the time it is told to stop.
    this.process.stdin.on('error', () => {})
    this.readLooks(lookSize(options.capture.source.capture), options.onLook)

    const stopSound = this.sendSound()
    this.ended = new Promise((resolve) => {
      const end = (code: number | null) => {
        stopSound()
        resolve({ wasStopped: this.wasStopped, isComplete: code === 0, log: this.log })
      }
      this.process.on('close', end)
      this.process.on('error', (error) => {
        this.log += error.message
        end(null)
      })
    })
  }

  /** Seconds of video so far. */
  get time(): number {
    return this.lastLook ? this.lastLook.time + now() - this.lastLook.arrival : 0
  }

  /** Finishes the file. */
  async stop(): Promise<void> {
    this.wasStopped = true
    this.process.stdin.write('q')
    const timer = setTimeout(() => this.process.kill(), STOP_TIMEOUT)
    await this.ended
    clearTimeout(timer)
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
        const time = readTime(buffer.subarray(size))
        this.lastLook = { time, arrival: now() }
        this.startTime ??= now() - time
        this.started.resolve()
        onLook(image, time)
      }
    })
  }

  private sendSound(): () => void {
    const { server, sound } = this
    if (!server || !sound) return () => {}

    let socket: Socket | undefined
    let timeline: AudioTimeline | undefined
    const send = () => {
      if (this.startTime === undefined || !socket) return
      timeline ??= new AudioTimeline(this.startTime)
      while (!socket.writableNeedDrain) {
        const pcm = timeline.take(now())
        if (!pcm) return
        socket.write(pcm)
      }
    }
    server.on('connection', (connection) => {
      socket = connection.on('drain', send).on('error', () => {})
    })
    const stopListening = sound((pcm) => {
      send()
      timeline?.add(pcm, now())
      send()
    })
    // Keeps the track going with silence while nothing is heard.
    const timer = setInterval(send, 200)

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
