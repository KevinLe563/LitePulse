import { describe, expect, it } from 'vitest'
import { AUDIO_RATE } from '../src/main/ffmpeg/capture.ts'
import { SoundMixer } from '../src/main/recording/audioTimeline.ts'

const CHUNK = 1920
const CHUNK_SECONDS = CHUNK / AUDIO_RATE
/** Any constant value but silence. */
const LOUD = 1000

/** Sound that starts at a loud frame, so that its place shows. */
function sound(value: number, length = CHUNK): Int16Array {
  return new Int16Array(2 * length).fill(value)
}

/** Listens for some seconds, and returns the left channel of the track. */
function listen(
  seconds: number,
  { speed = 1, isHeard = () => true, jitter = () => 0 }: Partial<SoundCard> = {},
): number[] {
  const mixer = new SoundMixer()
  const track: number[] = []
  for (let i = 0; i * CHUNK_SECONDS < seconds; i++) {
    const heardAt = (i * CHUNK_SECONDS) / speed
    // Every second of sound has its own value.
    const pcm = sound(LOUD + Math.floor(i * CHUNK_SECONDS))
    if (isHeard(heardAt)) mixer.add('speakers', pcm, heardAt + jitter(i))
    track.push(...takeAll(mixer, heardAt + CHUNK_SECONDS))
  }
  return track
}

interface SoundCard {
  speed: number
  isHeard: (time: number) => boolean
  /** How far the reported time is off. */
  jitter: (chunk: number) => number
}

function takeAll(mixer: SoundMixer, now: number): number[] {
  const track: number[] = []
  for (let pcm = mixer.take(CHUNK, now); pcm; pcm = mixer.take(CHUNK, now)) {
    for (let i = 0; i < pcm.length; i += 2) track.push(pcm[i])
  }
  return track
}

/** Where the track holds the first sound of the given second, in seconds. */
const placeOf = (track: number[], second: number) => track.indexOf(LOUD + second) / AUDIO_RATE

describe('SoundMixer', () => {
  it('puts sound where it was heard, after a short silence', () => {
    const track = listen(10)
    expect(track.slice(0, 0.5 * AUDIO_RATE).every((value) => value === 0)).toBe(true)
    expect(track.slice(0.55 * AUDIO_RATE).every((value) => value !== 0)).toBe(true)
    expect(placeOf(track, 1)).toBeCloseTo(1, 3)
    expect(placeOf(track, 9)).toBeCloseTo(9, 3)
  })

  it.each([0.9998, 1.0002])('follows a sound card that runs at %f times normal speed', (speed) => {
    const track = listen(600, { speed })
    for (const second of [100, 300, 590]) {
      expect(Math.abs(placeOf(track, second) - second / speed)).toBeLessThan(0.005)
    }
    expect(track.slice(AUDIO_RATE).every((value) => value !== 0)).toBe(true)
  })

  it('does not trust a single time', () => {
    // Most times are right, and some are up to 30 ms off.
    const jitter = (chunk: number) => (chunk % 5 === 3 ? 0.03 * Math.sin(chunk) : 0)
    const track = listen(60, { jitter })
    for (const second of [2, 30, 59]) {
      expect(Math.abs(placeOf(track, second) - second)).toBeLessThan(0.01)
    }
    expect(track.slice(AUDIO_RATE).every((value) => value !== 0)).toBe(true)
  })

  it('puts silence where sound is missing', () => {
    const track = listen(20, { isHeard: (time) => time < 5 || time > 8 })
    expect(placeOf(track, 4)).toBeCloseTo(4, 3)
    expect(track[7 * AUDIO_RATE]).toBe(0)
    expect(placeOf(track, 9)).toBeCloseTo(9, 3)
    expect(track.length / AUDIO_RATE).toBeCloseTo(20, 1)
  })

  it('moves sound that stays off', () => {
    // Something got lost, so the rest comes 40 ms late.
    const track = listen(20, { jitter: (chunk) => (chunk * CHUNK_SECONDS < 5 ? 0 : 0.04) })
    expect(placeOf(track, 8)).toBeCloseTo(8.04, 2)
  })

  it('waits for sound when the computer is busy', () => {
    const mixer = new SoundMixer()
    mixer.add('speakers', sound(LOUD), 0.5)
    const track = takeAll(mixer, 0.9)
    expect(track.length / AUDIO_RATE).toBeCloseTo(0.52, 1)
    mixer.add('speakers', sound(LOUD), 0.54)
    expect(takeAll(mixer, 0.95)).toHaveLength(CHUNK)
  })

  it('catches up with silence after nobody took the sound for a while', () => {
    const mixer = new SoundMixer()
    for (let i = 0; (i + 1) * CHUNK_SECONDS < 60; i++) {
      mixer.add('speakers', sound(LOUD + Math.floor(i * CHUNK_SECONDS)), i * CHUNK_SECONDS)
    }
    const track = takeAll(mixer, 60)
    expect(track[40 * AUDIO_RATE]).toBe(0)
    expect(placeOf(track, 55)).toBeCloseTo(55, 3)
  })

  it('mixes the computer and the microphone, also when one of them is silent', () => {
    const mixer = new SoundMixer()
    for (let i = 0; i < 100; i++) {
      const heardAt = i * CHUNK_SECONDS
      mixer.add('speakers', sound(20_000), heardAt)
      if (heardAt > 2) mixer.add('microphone', sound(heardAt > 3 ? 20_000 : -5000), heardAt)
    }
    const track = takeAll(mixer, 4)
    expect(track[1 * AUDIO_RATE]).toBe(20_000)
    expect(track[2.5 * AUDIO_RATE]).toBe(15_000)
    expect(track[3.3 * AUDIO_RATE]).toBe(32_767)
  })
})
