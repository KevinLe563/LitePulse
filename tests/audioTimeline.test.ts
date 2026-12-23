import { describe, expect, it } from 'vitest'
import { AUDIO_RATE } from '../src/main/ffmpeg/capture.ts'
import { AudioTimeline } from '../src/main/recording/audioTimeline.ts'

const CHUNK = 2048
const CHUNK_SECONDS = CHUNK / AUDIO_RATE

/** Sound in which every frame holds its own number, so that any slip shows. */
function numbered(first: number, length = CHUNK): Buffer {
  const pcm = Buffer.alloc(length * 4)
  for (let i = 0; i < length; i++) pcm.writeInt32LE(first + i + 1, i * 4)
  return pcm
}

/** Everything the timeline has ready, as the numbers from `numbered`. Silence is 0. */
function takeAll(timeline: AudioTimeline, now: number): number[] {
  const frames: number[] = []
  for (let pcm = timeline.take(now); pcm; pcm = timeline.take(now)) {
    for (let i = 0; i < pcm.length; i += 4) frames.push(pcm.readInt32LE(i))
  }
  return frames
}

/** Where the track holds the given frame, in seconds. */
const placeOf = (track: number[], frame: number) => track.indexOf(frame) / AUDIO_RATE

describe('AudioTimeline', () => {
  it('passes steady sound on unchanged, from the first video frame', () => {
    const timeline = new AudioTimeline(100)
    // The first chunk began before the video did.
    timeline.add(numbered(0), 100.01)
    timeline.add(numbered(CHUNK), 100.01 + CHUNK_SECONDS)
    const track = takeAll(timeline, 100.1)
    const skipped = CHUNK - 0.01 * AUDIO_RATE
    expect(track[0]).toBe(skipped + 1)
    expect(track).toHaveLength(2 * CHUNK - skipped)
    expect(track.every((frame, i) => i === 0 || frame === track[i - 1] + 1)).toBe(true)
  })

  it.each([0.9998, 1.0002])('follows a sound card that runs at %f times normal speed', (speed) => {
    const timeline = new AudioTimeline(0)
    const track: number[] = []
    const seconds = 600
    for (let i = 0; i * CHUNK_SECONDS < seconds; i++) {
      const now = ((i + 1) * CHUNK_SECONDS) / speed + 0.01 * (i % 3)
      timeline.add(numbered(i * CHUNK), now)
      track.push(...takeAll(timeline, now))
    }
    const frame = Math.round(590 * speed * AUDIO_RATE)
    expect(Math.abs(placeOf(track, frame) - 590)).toBeLessThan(0.02)
    expect(track.filter((value) => value === 0)).toHaveLength(0)
  })

  it('puts silence where sound is missing', () => {
    const timeline = new AudioTimeline(0)
    const track: number[] = []
    for (let i = 0; i * CHUNK_SECONDS < 20; i++) {
      const now = (i + 1) * CHUNK_SECONDS
      const isMissing = now > 5 && now < 8
      if (!isMissing) timeline.add(numbered(i * CHUNK), now)
      track.push(...takeAll(timeline, now))
    }
    expect(placeOf(track, 4 * AUDIO_RATE)).toBeCloseTo(4, 2)
    expect(track[7 * AUDIO_RATE]).toBe(0)
    expect(placeOf(track, 15 * AUDIO_RATE)).toBeCloseTo(15, 2)
    expect(track.length / AUDIO_RATE).toBeCloseTo(20, 1)
  })

  it('does not mistake a busy computer for missing sound', () => {
    const timeline = new AudioTimeline(0)
    const track: number[] = []
    for (let i = 0; i * CHUNK_SECONDS < 12; i++) {
      const heard = (i + 1) * CHUNK_SECONDS
      // Everything heard between 5 and 5.4 seconds arrives at once.
      const now = heard > 5 && heard < 5.4 ? 5.4 : heard
      timeline.add(numbered(i * CHUNK), now)
      track.push(...takeAll(timeline, now))
    }
    expect(track.every((frame, i) => frame === i + 1)).toBe(true)
  })

  it('catches up with silence after nobody took the sound for a while', () => {
    const timeline = new AudioTimeline(0)
    let i = 0
    for (; (i + 1) * CHUNK_SECONDS < 60; i++) {
      timeline.add(numbered(i * CHUNK), (i + 1) * CHUNK_SECONDS)
    }
    const track = takeAll(timeline, 60)
    expect(track[40 * AUDIO_RATE]).toBe(0)
    expect(placeOf(track, 55 * AUDIO_RATE)).toBeCloseTo(55, 2)
  })
})
