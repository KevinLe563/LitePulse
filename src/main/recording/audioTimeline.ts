import { AUDIO_CHANNELS, AUDIO_RATE } from '../ffmpeg/capture.ts'

/** One moment of sound: 16 bits for each channel. */
const FRAME_BYTES = 2 * AUDIO_CHANNELS
/** Sound kept while nobody takes it, such as when the game is minimised. */
const MAX_WAITING = 10 * AUDIO_RATE
/** With no new sound for this long, silence takes its place. */
const PATIENCE = 0.5 * AUDIO_RATE
/** Sound that is off by less than this is left alone. */
const SMALL_DRIFT = 0.005 * AUDIO_RATE
/** Sound that is off by more than this is moved at once instead of bit by bit. */
const BIG_DRIFT = 0.06 * AUDIO_RATE

/** Positions and lengths are counted in frames from the start of the video. */
interface Chunk {
  start: number
  pcm: Buffer
}

/**
 * Lines up sound with the picture.
 *
 * Sound arrives in chunks at irregular moments, from a sound card whose clock runs
 * slightly faster or slower than the computer's. This turns the chunks into one
 * track that starts with the first video frame and has no gaps or overlaps.
 */
export class AudioTimeline {
  private readonly startTime: number
  private waiting: Chunk[] = []
  /** Where the next chunk goes. */
  private end: number | undefined
  /** How much of the track has been taken. */
  private taken = 0
  /** How late the last few chunks were, compared to where they were placed. */
  private delays: Array<{ time: number; delay: number }> = []

  /** @param startTime When the video started, in seconds on any steady clock. */
  constructor(startTime: number) {
    this.startTime = startTime
  }

  /** Adds stereo 16-bit sound that has just been heard. */
  add(pcm: Buffer, now: number): void {
    const length = pcm.length / FRAME_BYTES
    const heardAt = this.frameAt(now) - length
    this.end ??= heardAt
    const drift = this.driftAfter(heardAt - this.end, now)

    let start = this.end
    if (Math.abs(drift) > BIG_DRIFT) {
      start += drift
    } else if (Math.abs(drift) > SMALL_DRIFT) {
      // One frame more or less in a chunk can't be heard.
      pcm =
        drift > 0 ? Buffer.concat([pcm.subarray(0, FRAME_BYTES), pcm]) : pcm.subarray(FRAME_BYTES)
    }
    this.waiting.push({ start, pcm })
    while (start - this.waiting[0].start > MAX_WAITING) this.waiting.shift()

    const end = start + pcm.length / FRAME_BYTES
    const correction = end - (this.end + length)
    for (const entry of this.delays) entry.delay -= correction
    this.end = end
  }

  /** The next piece of the track, or undefined if there is nothing to send yet. */
  take(now: number): Buffer | undefined {
    while (this.waiting.length > 0) {
      const { start, pcm } = this.waiting[0]
      if (start > this.taken) return this.silence(start - this.taken)
      this.waiting.shift()

      const fresh = pcm.subarray((this.taken - start) * FRAME_BYTES)
      if (fresh.length > 0) {
        this.taken += fresh.length / FRAME_BYTES
        return fresh
      }
    }
    const missing = this.frameAt(now) - PATIENCE - this.taken
    return missing > 0 ? this.silence(missing) : undefined
  }

  /**
   * How far the sound has drifted from the picture. Chunks are often late, when the
   * computer is busy, but never early. So the smallest recent delay is the true drift.
   */
  private driftAfter(delay: number, now: number): number {
    const last = this.delays.at(-1)
    if (last && now - last.time > 0.5) this.delays = []
    this.delays.push({ time: now, delay })
    this.delays = this.delays.filter((entry) => now - entry.time <= 4)
    const hasEnough = now - this.delays[0].time >= 1
    return hasEnough ? Math.min(...this.delays.map((entry) => entry.delay)) : 0
  }

  private silence(length: number): Buffer {
    const piece = Math.min(length, AUDIO_RATE)
    this.taken += piece
    return Buffer.alloc(piece * FRAME_BYTES)
  }

  private frameAt(time: number): number {
    return Math.round((time - this.startTime) * AUDIO_RATE)
  }
}
