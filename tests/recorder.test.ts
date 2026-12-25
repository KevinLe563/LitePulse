import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CLOCK_PIPE, captureArgs } from '../src/main/ffmpeg/capture.ts'
import { copyPart, joinParts } from '../src/main/ffmpeg/edit.ts'
import { SOFTWARE_ENCODER } from '../src/main/ffmpeg/encoders.ts'
import { Ffmpeg } from '../src/main/ffmpeg/ffmpeg.ts'
import { NO_VIEW } from '../src/main/games/detector.ts'
import { Recorder } from '../src/main/recording/recorder.ts'
import { FFMPEG, hasFfmpeg, usualGap } from './support/ffmpeg.ts'
import { findSignals, playSignals } from './support/signals.ts'

/** The fewer looks there are, the longer something can get stuck between two of them. */
const LOOK_EVERY = 2
const settings = {
  scaler: 'cpu',
  encoder: SOFTWARE_ENCODER,
  fps: 60,
  quality: 'small',
  view: NO_VIEW,
  looksPerSecond: 1 / LOOK_EVERY,
} as const

/** Shows each picture at its time, whether or not somebody takes it. Games do the same. */
const LIVE = 'realtime,settb=AVTB,setpts=RTCTIME/(TB*1000000)'

/** Sound that is further from its picture than this is noticeable. */
const MAX_DELAY = 0.025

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
    const graph = args.indexOf('-filter_complex') + 1
    // Nobody reads the times of the frames here.
    args[graph] = args[graph].replace('[0:v]', game).replace(`pipe\\:${CLOCK_PIPE}`, 'pipe\\:1')
    await ffmpeg.run(args)

    // A busy computer can show a picture a little late. Frames that get stuck take longer.
    expect(await usualGap(ffmpeg, file, LOOK_EVERY)).toBeLessThan(0.08)
  })

  it.concurrent('writes down when the picture has stopped, to find out why', async () => {
    const messages: string[] = []
    const game = "testsrc2=size=640x360:rate=60,realtime,select='not(between(t,2,3.2))'"
    const recorder = await Recorder.start({
      ffmpegPath: FFMPEG,
      capture: {
        ...settings,
        source: {
          method: 'input',
          args: ['-f', 'lavfi', '-i', game],
          capture: { width: 640, height: 360 },
        },
        file: join(folder, 'freeze.mp4'),
      },
      onLook: () => {},
      log: (message) => messages.push(message),
    })
    await sleep(5000)
    await recorder.stop()
    expect(messages).toHaveLength(1)
    // One frame in ten is reported, so this can be a little more.
    expect(messages[0]).toMatch(/^No picture for 1\.[2-4] s, (1\.[89]|2\.0) s into the recording/)
  })

  it.concurrent('keeps the sound in step with the picture', async () => {
    const fps = 30
    const game = await playSignals(fps)
    const file = join(folder, 'sound.mp4')
    const recorder = await Recorder.start({
      ffmpegPath: FFMPEG,
      capture: {
        ...settings,
        fps,
        source: { method: 'input', args: game.args, capture: { width: 640, height: 360 } },
        file,
      },
      sound: game.sound,
      onLook: () => {},
    })
    await sleep(8000)
    // Clips are made while the recording goes on, and can begin in the middle of a frame.
    const clip = join(folder, 'clip.mp4')
    await copyPart(ffmpeg, file, { start: 1.51, end: 4 }, clip)
    await recorder.stop()
    game.stop()
    const joined = join(folder, 'joined.mp4')
    await joinParts(ffmpeg, {
      parts: [
        { source: file, hasAudio: true, start: 1.51, end: 4.52 },
        { source: file, hasAudio: true, start: 4.99, end: 7.5 },
      ],
      encoder: SOFTWARE_ENCODER,
      format: { width: 640, height: 360, fps, quality: 'small' },
      target: joined,
    })

    const inFile = await findSignals(ffmpeg, file)
    const inClip = await findSignals(ffmpeg, clip)
    const inJoined = await findSignals(ffmpeg, joined)
    // A busy computer takes longer to stop, so there can be more of them at the end.
    expect(inFile.length).toBeGreaterThan(5)
    expect([inClip.length, inJoined.length]).toEqual([2, 4])
    for (const { delay } of [...inFile, ...inClip, ...inJoined]) {
      expect(Math.abs(delay)).toBeLessThan(MAX_DELAY)
    }
  })
})
