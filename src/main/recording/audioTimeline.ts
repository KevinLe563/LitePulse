import { AUDIO_CHANNELS, AUDIO_RATE } from '../ffmpeg/capture.ts'

/**
 * The track begins with silence, because it takes a moment to find out when exactly the
 * picture began.
 */
const LEAD_IN = 0.5 * AUDIO_RATE
/** With no new sound for this long, silence takes its place. */
const PATIENCE = 0.5 * AUDIO_RATE
/** Sound kept while nobody takes it, such as when the game is minimised. */
const MAX_WAITING = 10 * AUDIO_RATE

/** Sound that is off by less than this is left alone. */
const SMALL_DRIFT = 0.002 * AUDIO_RATE
/** Sound that is usually off by more than this is moved at once. */
const BIG_DRIFT = 0.015 * AUDIO_RATE
/** Sound that is off by more than this comes after a pause. */
const PAUSE = 0.06 * AUDIO_RATE
/** How much longer or shorter sound can get without anybody hearing it. */
const MAX_STRETCH = 0.005
/** How many chunks count for the usual drift. */
const MEMORY = 50

/** Positions and lengths are counted in frames from the start of the video. */
interface Chunk {
  start: number
  pcm: Int16Array
}

/**
 * Lines up sound with the picture.
 *
 * Sound arrives in chunks, from a sound card whose clock runs slightly faster or slower
 * than the computer's. This turns the chunks into one track that starts with the first
 * video frame and has no gaps or overlaps.
 */
class AudioTimeline {
  /** Everything until here has arrived, and the next chunk goes here. */
  end = 0
  private waiting: Chunk[] = []
  /** How far the last chunks were from the place where they belong. */
  private drifts: number[] = []

  add(pcm: Int16Array, place: number): void {
    const drift = place - this.end
    this.drifts = [...this.drifts, drift].slice(-MEMORY)
    // A single time can be a bit off, so the middle one counts.
    const usual = this.drifts.toSorted((a, b) => a - b)[Math.floor(this.drifts.length / 2)]

    if (Math.abs(drift) > PAUSE) this.move(drift)
    else if (Math.abs(usual) > BIG_DRIFT) this.move(usual)
    else if (Math.abs(usual) > SMALL_DRIFT) {
      const most = Math.ceil((pcm.length / AUDIO_CHANNELS) * MAX_STRETCH)
      const change = Math.max(-most, Math.min(most, usual))
      pcm = stretch(pcm, change)
      this.drifts = this.drifts.map((entry) => entry - change)
    }

    this.waiting.push({ start: this.end, pcm })
    while (this.end - this.waiting[0].start > MAX_WAITING) this.waiting.shift()
    this.end += pcm.length / AUDIO_CHANNELS
  }

  private move(distance: number): void {
    this.end += distance
    this.drifts = []
  }

  /** The track between two places, with silence where nothing was heard. */
  read(from: number, until: number): Int16Array {
    const piece = new Int16Array(AUDIO_CHANNELS * (until - from))
    while (this.waiting.length > 0 && this.waiting[0].start < until) {
      const { start, pcm } = this.waiting[0]
      const first = Math.max(start, from)
      const wanted = pcm.subarray(
        AUDIO_CHANNELS * (first - start),
        AUDIO_CHANNELS * (until - start),
      )
      piece.set(wanted, AUDIO_CHANNELS * (first - from))
      if (start + pcm.length / AUDIO_CHANNELS > until) break
      this.waiting.shift()
    }
    return piece
  }
}

/** Mixes everything that is heard into one track. */
export class SoundMixer {
  private readonly timelines = new Map<string, AudioTimeline>()
  /** How much of the track has been taken. */
  private taken = 0

  /**
   * Adds stereo 16-bit sound.
   *
   * @param input Where it comes from.
   * @param heardAt When it began, in seconds from the start of the video.
   */
  add(input: string, pcm: Int16Array, heardAt: number): void {
    const place = Math.round(heardAt * AUDIO_RATE)
    if (place < LEAD_IN) return
    const timeline = this.timelines.get(input) ?? new AudioTimeline()
    this.timelines.set(input, timeline)
    timeline.add(pcm, place)
  }

  /**
   * The next piece of the track, or undefined while some of it is still to come.
   *
   * @param length How many frames to take.
   * @param now Seconds from the start of the video.
   */
  take(length: number, now: number): Int16Array | undefined {
    const from = this.taken
    const until = from + length
    const timelines = [...this.timelines.values()]
    const isDue = until <= Math.max(LEAD_IN, now * AUDIO_RATE - PATIENCE)
    const isComplete = timelines.length > 0 && timelines.every(({ end }) => end >= until)
    if (!isDue && !isComplete) return undefined

    this.taken = until
    const track = new Int16Array(AUDIO_CHANNELS * length)
    for (const timeline of timelines) {
      const heard = timeline.read(from, until)
      for (let i = 0; i < track.length; i++) {
        track[i] = Math.max(-32_768, Math.min(32_767, track[i] + heard[i]))
      }
    }
    return track
  }
}

/** Makes sound a few frames longer or shorter. */
function stretch(pcm: Int16Array, change: number): Int16Array {
  const length = pcm.length / AUDIO_CHANNELS
  const result = new Int16Array(AUDIO_CHANNELS * (length + change))
  const step = (length - 1) / (length + change - 1)
  for (let i = 0; i < length + change; i++) {
    const left = Math.min(length - 2, Math.floor(i * step))
    const share = i * step - left
    for (let channel = 0; channel < AUDIO_CHANNELS; channel++) {
      const at = AUDIO_CHANNELS * left + channel
      result[AUDIO_CHANNELS * i + channel] =
        pcm[at] * (1 - share) + pcm[at + AUDIO_CHANNELS] * share
    }
  }
  return result
}
