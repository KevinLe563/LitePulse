import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { SOFTWARE_ENCODER } from '../src/main/ffmpeg/encoders.ts'
import { Ffmpeg } from '../src/main/ffmpeg/ffmpeg.ts'
import { Library } from '../src/main/library/library.ts'
import { saveClip } from '../src/main/library/saveClip.ts'
import type { GameEvent } from '../src/shared/events.ts'
import type { Segment, Video } from '../src/shared/library.ts'
import { FFMPEG, hasFfmpeg } from './support/ffmpeg.ts'
import { findSignals, makeSignals } from './support/signals.ts'

describe.skipIf(!hasFfmpeg)('saving a clip', () => {
  const ffmpeg = new Ffmpeg(FFMPEG)
  let folder: string
  let library: Library
  let recording: Video

  /** A recording with an event at every flash. */
  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'litepulse-'))
    const rules = () => ({ cap: 1e12, recordingsFirst: false, keepDays: { clip: 0, recording: 0 } })
    library = new Library({ folder, ffmpeg, rules })
    await library.load()
    const file = library.newFile('recording', 'VALORANT')
    await makeSignals(ffmpeg, join(folder, file), 30, 30)
    const flashes = await findSignals(ffmpeg, join(folder, file))
    const events: GameEvent[] = flashes.map(({ time }) => ({ kind: 'kill', time }))
    const details = { game: 'valorant', createdAt: Date.now(), duration: 30, events } as const
    recording = await library.add({ kind: 'recording', file, title: 'VALORANT', ...details })
  }, 60_000)
  afterAll(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }))

  const save = (parts: Segment[]) =>
    saveClip(
      { videoId: recording.id, title: 'Clip', parts },
      {
        ...{ ffmpeg, library, encoder: SOFTWARE_ENCODER, onProgress: () => {} },
        settings: { fps: 30, quality: 'small' },
        signal: new AbortController().signal,
      },
    )

  it.each([
    ['one part', 8, [{ start: 3.027, end: 13.1 }]],
    [
      'many parts',
      12,
      // Each of them has one flash.
      Array.from({ length: 12 }, (_, i) => {
        const start = 2.42 * i + 0.6 + 0.013 * (i % 5)
        return { start, end: start + 1 + 0.007 * i }
      }),
    ],
  ])('keeps the time of everything that happens in %s', async (_, count, parts) => {
    const clip = await save(parts)
    const file = library.pathOf(clip)
    const flashes = await findSignals(ffmpeg, file)
    expect([clip.events.length, flashes.length]).toEqual([count, count])
    for (const [i, { time, delay }] of flashes.entries()) {
      expect(Math.abs(time - clip.events[i].time)).toBeLessThan(0.002)
      // Up to a frame passes before a flash can be seen, and some frames are missing.
      expect(Math.abs(delay)).toBeLessThan(0.07)
    }
    // The last frame can go on for a moment.
    const { duration } = await ffmpeg.probe(file)
    expect(Math.abs(duration - clip.duration)).toBeLessThan(0.1)
  })

  it('can start a tiny bit after the video', async () => {
    const clip = await save([{ start: 1e-16, end: 2 }])
    expect((await ffmpeg.probe(library.pathOf(clip))).duration).toBeCloseTo(2, 1)
  })
})
