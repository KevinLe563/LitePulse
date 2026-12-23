import { spawnSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AUDIO_RATE, captureArgs } from '../src/main/ffmpeg/capture.ts'
import { SOFTWARE_ENCODER } from '../src/main/ffmpeg/encoders.ts'
import { Ffmpeg } from '../src/main/ffmpeg/ffmpeg.ts'
import { Recorder, type SoundSource } from '../src/main/recording/recorder.ts'
import { FFMPEG, hasFfmpeg, usualGap } from './support/ffmpeg.ts'

/** The fewer looks there are, the longer something can get stuck between two of them. */
const LOOK_EVERY = 2
const settings = {
  scaler: 'cpu',
  encoder: SOFTWARE_ENCODER,
  fps: 60,
  quality: 'small',
  looksPerSecond: 1 / LOOK_EVERY,
} as const

/** Shows each picture at its time, whether or not somebody takes it. Games do the same. */
const LIVE = 'realtime,settb=AVTB,setpts=RTCTIME/(TB*1000000)'

/** Every few seconds, the screen turns white for a moment, and there is a tone. */
const SIGNAL_EVERY = 3
const SIGNAL_LENGTH = 0.1

const signals: SoundSource = (onSound) => {
  const silence = new Int16Array((2 * AUDIO_RATE) / 100)
  const tone = silence.map((_, i) => (i % 100 < 50 ? 5000 : -5000))
  const now = () => Math.floor(Date.now() / 10)
  let next = now()
  const timer = setInterval(() => {
    for (; next < now(); next++) {
      const isOn = (next / 100) % SIGNAL_EVERY < SIGNAL_LENGTH
      onSound(Buffer.from((isOn ? tone : silence).buffer))
    }
  }, 10)
  return () => clearInterval(timer)
}

describe.skipIf(!hasFfmpeg)('recording something live', () => {
  const ffmpeg = new Ffmpeg(FFMPEG)
  let folder: string
  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'litepulse-'))
  })
  afterAll(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }))

  it.concurrent('loses no frames after a look at the game', async () => {
    const file = join(folder, 'frames.mp4')
    const capture = { width: 1280, height: 720 }
    const args = captureArgs({ ...settings, source: { method: 'input', args: [], capture }, file })
    // On Windows, FFmpeg captures the game within its filters. Only then can frames get lost.
    const game = `testsrc2=size=1280x720:rate=60:duration=8,${LIVE},setpts=PTS-STARTPTS,`
    await ffmpeg.run(args.map((arg) => arg.replace('[0:v]', game)))

    expect(await usualGap(ffmpeg, file, LOOK_EVERY)).toBeLessThan(0.05)
  })

  it.concurrent('keeps the sound in step with the picture', async () => {
    const flash = `drawbox=color=white:thickness=fill:enable='lt(mod(t,${SIGNAL_EVERY}),${SIGNAL_LENGTH})'`
    const game = `color=black:size=640x360:rate=60,${LIVE},${flash},setpts=PTS-STARTPTS`
    const args = ['-f', 'lavfi', '-i', game]
    const file = join(folder, 'sound.mp4')
    const recorder = await Recorder.start({
      ffmpegPath: FFMPEG,
      capture: {
        ...settings,
        source: { method: 'input', args, capture: { width: 640, height: 360 } },
        file,
      },
      sound: signals,
      onLook: () => {},
    })
    await sleep(2.5 * SIGNAL_EVERY * 1000)
    await recorder.stop()

    const decode = (...to: string[]) =>
      spawnSync(FFMPEG, ['-i', file, ...to, 'pipe:1'], { maxBuffer: 1e8 }).stdout
    const brightness = decode('-vf', 'fps=100,scale=1:1,format=gray', '-f', 'rawvideo')
    const { buffer, byteOffset, length } = decode('-ac', '1', '-f', 's16le')
    const sound = new Int16Array(buffer, byteOffset, length / 2)
    const heard = beginnings(sound, AUDIO_RATE, 1000)
    // The sound of the last moments may not have made it into the file.
    const end = brightness.length / 100 - 0.5
    const seen = beginnings(brightness, 100, 128).filter((time) => time < end)
    expect(seen).not.toEqual([])
    for (const time of seen) {
      expect(Math.min(...heard.map((other) => Math.abs(other - time)))).toBeLessThan(0.1)
    }
  })
})

/** The seconds at which something begins, after a second or more without it. */
function beginnings(values: ArrayLike<number>, rate: number, threshold: number): number[] {
  const found: number[] = []
  let last = 0
  for (let i = 0; i < values.length; i++) {
    if (values[i] <= threshold) continue
    if (i - last > rate) found.push(i / rate)
    last = i
  }
  return found
}
