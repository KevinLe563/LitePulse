import { once } from 'node:events'
import { type AddressInfo, createServer } from 'node:net'
import { now } from '../../src/main/clock.ts'
import { AUDIO_RATE } from '../../src/main/ffmpeg/capture.ts'
import type { Ffmpeg } from '../../src/main/ffmpeg/ffmpeg.ts'
import type { SoundSource } from '../../src/main/recording/recorder.ts'

/**
 * Every now and then, the picture turns white for a moment, and there is a tone. This
 * doesn't go along with any frame rate, so signals come at every point within a frame.
 */
const SIGNAL_EVERY = 1.21
const SIGNAL_LENGTH = 0.1

const FRAME = { width: 64, height: 36 }
const SOUND_LENGTH = 0.01 * AUDIO_RATE

const isSignal = (time: number) => time >= 0 && time % SIGNAL_EVERY < SIGNAL_LENGTH

/** Something like a game, whose picture and sound have exactly known times. */
export async function playSignals(fps: number) {
  /** When the first frame is shown. */
  let start = Number.POSITIVE_INFINITY
  // Some noise, because FFmpeg takes long to write a file with nothing in it.
  const noise = () => 24 * Math.random()
  const frame = (value: number) =>
    Buffer.from(Array.from({ length: FRAME.width * FRAME.height }, () => value + noise()))

  const server = createServer((socket) => {
    let count = 0
    start = now()
    const timer = setInterval(() => {
      for (; start + count / fps <= now(); count++) {
        socket.write(frame(isSignal(count / fps) ? 220 : 20))
      }
    }, 2)
    socket.on('error', () => {}).on('close', () => clearInterval(timer))
  })
  await once(server.listen(0, '127.0.0.1'), 'listening')
  const { port } = server.address() as AddressInfo

  const sound: SoundSource = (onSound) => {
    let heardAt = now()
    const timer = setInterval(() => {
      for (; heardAt + SOUND_LENGTH / AUDIO_RATE <= now(); heardAt += SOUND_LENGTH / AUDIO_RATE) {
        const pcm = new Int16Array(2 * SOUND_LENGTH)
        for (let i = 0; i < SOUND_LENGTH; i++) {
          const value = isSignal(heardAt + i / AUDIO_RATE - start) ? 5000 : 0
          pcm.fill(i % 100 < 50 ? value : -value, 2 * i, 2 * i + 2)
        }
        onSound('speakers', pcm, heardAt)
      }
    }, 10)
    return () => clearInterval(timer)
  }

  const size = `${FRAME.width}x${FRAME.height}`
  const format = ['-f', 'rawvideo', '-pixel_format', 'gray', '-video_size', size]
  return {
    /** The picture, as an input for FFmpeg. */
    args: [...format, '-framerate', `${fps}`, '-i', `tcp://127.0.0.1:${port}`],
    sound,
    stop: () => server.close(),
  }
}

/** Makes a video of such a game. Some frames are missing, like in a real recording. */
export async function makeSignals(ffmpeg: Ffmpeg, file: string, seconds: number, fps: number) {
  const isOn = (time: string) => `lt(mod(${time},${SIGNAL_EVERY}),${SIGNAL_LENGTH})`
  const { width, height } = FRAME
  const picture = `color=black:size=${width}x${height}:rate=${fps}:duration=${seconds}`
  const flashes = `geq=lum='if(${isOn('T')},220,20)':cb=128:cr=128`
  const tones = `if(${isOn('t')},0.2*sin(2*PI*1000*t),0)`
  await ffmpeg.run([
    ...['-f', 'lavfi', '-i', `${picture},select='mod(n,7)-3',${flashes},format=yuv420p`],
    ...['-f', 'lavfi', '-i', `aevalsrc='${tones}':sample_rate=${AUDIO_RATE}:duration=${seconds}`],
    ...['-c:v', 'libx264', '-g', `${fps}`, '-bf', '0', '-fps_mode', 'vfr', '-c:a', 'aac', file],
  ])
}

/** A flash in a video. */
export interface Signal {
  /** Seconds from the start of the video. */
  time: number
  /** How many seconds later the tone begins. This is negative if it comes before the flash. */
  delay: number
  /** Seconds since the frame before, in which there was no flash yet. */
  gap: number
}

/** Finds all flashes that have a tone. */
export async function findSignals(ffmpeg: Ffmpeg, file: string): Promise<Signal[]> {
  // The picture gets an output of its own. In the log, other lines can end up inside its lines.
  const picture = ['-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-']
  const sound = ['-af', 'silencedetect=noise=-30dB:duration=0.5']
  let seen = ''
  const log = await ffmpeg.run(['-i', file, ...picture, ...sound, '-f', 'null', '-'], {
    onOutput: (data) => {
      seen += data
    },
  })
  const heard = [...log.matchAll(/silence_end: ([\d.]+)/g)].map(([, time]) => Number(time))
  const brightness = /pts_time:([\d.]+)\s+lavfi\.signalstats\.YAVG=([\d.]+)/g
  const frames = [...seen.matchAll(brightness)].map(([, time, mean]) => ({
    time: Number(time),
    isWhite: Number(mean) > 128,
  }))
  return frames.flatMap(({ time, isWhite }, i) => {
    if (!isWhite || i === 0 || frames[i - 1].isWhite) return []
    const nearest = heard.toSorted((a, b) => Math.abs(a - time) - Math.abs(b - time))[0]
    if (!(Math.abs(nearest - time) < SIGNAL_EVERY / 4)) return []
    return [{ time, delay: nearest - time, gap: time - frames[i - 1].time }]
  })
}
