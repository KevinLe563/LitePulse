import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { SOFTWARE_ENCODER } from '../src/main/ffmpeg/encoders.ts'
import { Ffmpeg } from '../src/main/ffmpeg/ffmpeg.ts'
import { Library } from '../src/main/library/library.ts'
import { saveMontage } from '../src/main/library/saveMontage.ts'
import type { GameId } from '../src/shared/games.ts'
import type { Video } from '../src/shared/library.ts'
import { EMPTY_MONTAGE, type Montage } from '../src/shared/montage.ts'
import { FFMPEG, hasFfmpeg } from './support/ffmpeg.ts'
import { findSignals, makeSignals } from './support/signals.ts'

const DURATION = 24

describe.skipIf(!hasFfmpeg)('saving a montage', () => {
  const ffmpeg = new Ffmpeg(FFMPEG)
  let folder: string
  let library: Library
  /** Clips that have nothing in common, with an event at every flash. */
  let clips: Video[]
  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'litepulse-'))
    library = new Library({ folder, ffmpeg, rules: () => ({ cap: 1e12, recordingsFirst: false }) })
    await library.load()
    clips = [
      await addClip('valorant', 60, []),
      await addClip('valorant', 30, ['-vf', 'scale=48:36']),
      await addClip('league', 25, ['-ac', '1', '-ar', '44100']),
      await addClip('league', 60, ['-vf', 'scale=128:72', '-bf', '2']),
    ]
  }, 60_000)
  afterAll(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }))

  async function addClip(game: GameId, fps: number, changes: string[]): Promise<Video> {
    const [source, file] = [join(folder, 'source.mp4'), library.newFile('clip', game)]
    const target = join(folder, file)
    await makeSignals(ffmpeg, source, DURATION, fps)
    const video = ['-c:v', 'libx264', '-g', `${fps}`, '-bf', '0', '-fps_mode', 'vfr']
    await ffmpeg.run(['-i', source, ...video, '-c:a', 'aac', ...changes, target])
    const flashes = await findSignals(ffmpeg, target)
    const events = flashes.map(({ time }) => ({ kind: 'kill', time }) as const)
    const details = { file, title: game, game, createdAt: 0, duration: DURATION, events }
    return library.add({ kind: 'clip', ...details })
  }

  async function save(montage: Partial<Montage>) {
    const video = await saveMontage(
      { ...EMPTY_MONTAGE, title: 'Best of', ...montage },
      {
        ...{ ffmpeg, library, encoder: SOFTWARE_ENCODER, onProgress: () => {} },
        settings: { fps: 60, quality: 'small' },
        signal: new AbortController().signal,
      },
    )
    return { video, file: library.pathOf(video) }
  }

  it('keeps the time of everything that happens in the clips', async () => {
    // Each of them has one flash.
    const parts = Array.from({ length: 12 }, (_, i) => {
      const start = 1.21 * i + 0.6 + 0.013 * (i % 5)
      return { videoId: clips[i % 4].id, start, end: start + 1.21 + 0.007 * (i % 9) }
    })
    const { video, file } = await save({ parts })
    expect(video).toMatchObject({ kind: 'montage', title: 'Best of', starred: true })
    expect(video.file).toBe('Montages/Best of.mp4')
    // They are from different games.
    expect(video.game).toBeUndefined()
    expect(await ffmpeg.probe(file)).toMatchObject({ width: 128, height: 72, hasAudio: true })

    const flashes = await findSignals(ffmpeg, file)
    expect([video.events.length, flashes.length]).toEqual([12, 12])
    for (const [i, { time, delay }] of flashes.entries()) {
      expect(Math.abs(time - video.events[i].time)).toBeLessThan(0.002)
      // Up to a frame passes before a flash can be seen, and some frames are missing.
      expect(Math.abs(delay)).toBeLessThan(0.09)
    }
  })

  it('puts a song in the background', async () => {
    // Something is heard from 5 to 20 seconds.
    const song = join(folder, 'song.flac')
    const tone = 'if(between(t,5,20),0.5*sin(2*PI*440*t),0)'
    const sound = `aevalsrc='${tone}|${tone}':sample_rate=44100:duration=30`
    await ffmpeg.run(['-f', 'lavfi', '-i', sound, song])
    const parts = [clips[0], clips[1]].map(({ id }) => ({ videoId: id, start: 1, end: 6 }))
    const listen = async (start: number, musicVolume = 1) => {
      const music = { file: song, start }
      const { video, file } = await save({ parts, music, clipVolume: 0, musicVolume })
      expect(video.game).toBe('valorant')
      const loudness = async (from: number, seconds: number) => {
        const range = ['-ss', `${from}`, '-t', `${seconds}`, '-i', file]
        const log = await ffmpeg.run([...range, '-af', 'volumedetect', '-f', 'null', '-'])
        return Number(log.match(/mean_volume: (-?[\d.]+) dB/)?.[1])
      }
      const silence = ['-af', 'silencedetect=noise=-50dB:duration=0.3', '-f', 'null', '-']
      const log = await ffmpeg.run(['-i', file, ...silence])
      const times = [...log.matchAll(/silence_(?:start|end): (-?[\d.]+)/g)].map(([, t]) => +t)
      return { loudness, times }
    }

    // Its first 3.5 seconds are left out.
    const early = await listen(-3.5)
    expect(early.times[1]).toBeCloseTo(1.5, 1)
    expect(await early.loudness(4, 1)).toBeCloseTo(-9, 0)
    // It fades away.
    expect(await early.loudness(8.95, 0.1)).toBeCloseTo(-15, 0)
    expect(await early.loudness(9.9, 0.05)).toBeLessThan(-30)

    // It only begins after 2 seconds, and it is not as loud.
    const late = await listen(2, 0.5)
    expect(late.times[1]).toBeCloseTo(7, 1)
    expect(await late.loudness(7.2, 0.5)).toBeCloseTo(-15, 0)

    // It is over before the montage, which goes on without it.
    const short = await listen(-16)
    expect(short.times[0]).toBeCloseTo(4, 1)
    expect(short.times[1]).toBeCloseTo(10, 1)
  })
})
