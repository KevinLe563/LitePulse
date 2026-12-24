import { expect, it } from 'vitest'
import { Resampler } from '../src/renderer/resampler.ts'

const RATE = 48_000
const TONES = [440, 1000].map((pitch) => (time: number) => Math.sin(2 * Math.PI * pitch * time))

it.each([16_000, 44_100, 96_000])('turns sound at %d Hz into 48 kHz', (rate) => {
  const resampler = new Resampler(rate, RATE, TONES.length)
  const length = rate / 100
  let end: number | undefined
  let error = 0
  for (let piece = 0; piece < 100; piece++) {
    const timeOf = (sample: number) => (piece * length + sample) / rate
    const { samples, start } = resampler.add(
      TONES.map((tone) => Float32Array.from({ length }, (_, i) => tone(timeOf(i)))),
    )
    // Each piece goes on where the last one ended.
    const time = timeOf(start)
    if (end !== undefined) expect(time).toBeCloseTo(end, 8)
    end = time + samples[0].length / RATE
    // The first piece comes after silence.
    if (piece < 2) continue
    TONES.forEach((tone, channel) => {
      samples[channel].forEach((value, i) => {
        error = Math.max(error, Math.abs(value - tone(time + i / RATE)))
      })
    })
  }
  expect(end).toBeCloseTo(1, 2)
  expect(error).toBeLessThan(0.01)
})
