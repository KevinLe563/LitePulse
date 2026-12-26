import { describe, expect, it } from 'vitest'
import { BEAT_RATE, findRhythm } from '../src/main/library/beats.ts'
import { createRandom, makeSong } from './support/song.ts'

describe('the beats of a song', () => {
  it.each([
    { tempo: 90, start: 0.8 },
    { tempo: 117.3, start: 0.05 },
    { tempo: 128, start: 0.37 },
    { tempo: 150, start: 1.21 },
  ])('are found at $tempo beats per minute', async ({ tempo, start }) => {
    const { beats } = await findRhythm(makeSong({ tempo, start, bars: 16 }))
    expect(beats.length).toBeGreaterThan(58)
    // The ends are less certain, and nobody cuts there.
    const errors = beats.slice(4, -4).map((beat) => {
      const count = ((beat - start) * tempo) / 60
      return (Math.abs(count - Math.round(count)) * 60) / tempo
    })
    expect(Math.max(...errors)).toBeLessThan(0.02)
  })

  it('come with the drop', async () => {
    const song = { tempo: 128, start: 0.37, bars: 24, dropBar: 12 }
    expect((await findRhythm(makeSong(song))).drop).toBeCloseTo(0.37 + (12 * 4 * 60) / 128, 1)
    expect((await findRhythm(makeSong({ ...song, dropBar: undefined }))).drop).toBeUndefined()
  })

  it("aren't made up where there are none", async () => {
    const random = createRandom()
    const noise = Float32Array.from({ length: 20 * BEAT_RATE }, random)
    expect(await findRhythm(noise)).toEqual({ beats: [] })
    expect(await findRhythm(new Float32Array(20 * BEAT_RATE))).toEqual({ beats: [] })
    expect(await findRhythm(new Float32Array(BEAT_RATE))).toEqual({ beats: [] })
    expect(await findRhythm(new Float32Array())).toEqual({ beats: [] })
  })
})
