import { setImmediate } from 'node:timers/promises'

/** The beats of a song, all in seconds. */
export interface Rhythm {
  /** Empty if it has no clear beat. */
  beats: number[]
  /** The beat at which everything gets louder at once, if there is one. */
  drop?: number
}

/** The sound comes with this many samples per second. */
export const BEAT_RATE = 24_000

/** From one look at the sound to the next, which is a hundredth of a second. */
const HOP = 240
const HOPS_PER_SECOND = BEAT_RATE / HOP
const WINDOW = 1024
/** Bands get wider the higher they are, just like for our ears. */
const BANDS = 32
/** The ones with the kick and the bass. */
const LOW_BANDS = 6

/** Beats per minute. */
const [SLOWEST, FASTEST] = [60, 200]
/** If the same song could be counted at several speeds, the one closest to this is right. */
const USUAL_TEMPO = 120
/** How much beats have to keep the same distance, compared to being where something is heard. */
const STEADINESS = 400
/** Songs with a beat are far above this, and speech is far below. See `clarityOf`. */
const MIN_CLARITY = 2.5

/** So many beats before and after a drop are compared. */
const DROP_BEATS = 16
/** How much louder it has to get, both for good and at once. See `findDrop`. */
const MIN_DROP = 0.55

/**
 * Finds the beats of a song: first how often something new is heard, then how fast the song
 * is, and then the row of beats that fits both best.
 *
 * It takes breaks, so that everything else can go on in the meantime.
 *
 * @param samples One channel at `BEAT_RATE`, from -1 to 1.
 */
export async function findRhythm(samples: Float32Array): Promise<Rhythm> {
  const { onsets, loudness, bass } = await listen(samples)
  const period = findPeriod(onsets)
  if (!period) return { beats: [] }
  const places = smooth(followBeats(onsets, period))
  if (places.length < 8 || clarityOf(onsets, places) < MIN_CLARITY) return { beats: [] }
  const beats = places.map((place) => place / HOPS_PER_SECOND)
  const drop = findDrop(places, loudness, bass)
  return { beats, drop: drop === undefined ? undefined : beats[drop] }
}

/** Looks at the sound a hundred times per second. */
async function listen(samples: Float32Array) {
  const amount = Math.max(0, Math.ceil(samples.length / HOP))
  const [onsets, loudness, bass] = [0, 0, 0].map(() => new Float32Array(amount))
  const edges = Array.from({ length: BANDS + 1 }, (_, i) =>
    Math.round((40 * 250 ** (i / BANDS) * WINDOW) / BEAT_RATE),
  ).map((edge, i) => Math.max(edge, i + 1))
  const shape = Float32Array.from({ length: WINDOW }, (_, i) => {
    return 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW)
  })
  const [real, imaginary] = [new Float32Array(WINDOW), new Float32Array(WINDOW)]
  /** The last few looks. Compared to only the last one, a vibrato doesn't count as something new. */
  const before = [0, 0, 0].map(() => new Float32Array(BANDS))

  for (let hop = 0; hop < amount; hop++) {
    if (hop % 500 === 499) await setImmediate()
    let power = 0
    for (let i = 0; i < WINDOW; i++) {
      const sample = samples[hop * HOP + i - WINDOW / 2] ?? 0
      power += sample * sample
      real[i] = sample * shape[i]
      imaginary[i] = 0
    }
    loudness[hop] = Math.sqrt(power / WINDOW)
    transform(real, imaginary)
    const now = before[hop % 3]
    const old = before[hop % 3].slice()
    for (let band = 0; band < BANDS; band++) {
      let energy = 0
      for (let i = edges[band]; i < Math.max(edges[band] + 1, edges[band + 1]); i++) {
        energy += Math.hypot(real[i], imaginary[i])
      }
      if (band < LOW_BANDS) bass[hop] += energy
      now[band] = Math.log1p(10 * energy)
      const known = Math.max(old[band], before[(hop + 1) % 3][band])
      const isNew = now[band] - known
      if (hop > 2 && isNew > 0) onsets[hop] += isNew * (band < LOW_BANDS ? 2 : 1)
    }
  }
  return { onsets: level(onsets), loudness, bass }
}

/** Takes out what is always there, and makes quiet parts of the song count as much as loud ones. */
function level(values: Float32Array): Float32Array {
  const reach = HOPS_PER_SECOND / 2
  const calm = Float32Array.from(averages(values, reach), (mean, i) =>
    Math.max(0, values[i] - mean),
  )
  const all = calm.reduce((sum, value) => sum + value, 0) / (calm.length || 1)
  const around = averages(calm, 4 * HOPS_PER_SECOND)
  return calm.map((value, i) => value / (around[i] + 0.3 * all + 1e-9))
}

/** The average of what is around each value. */
function averages(values: Float32Array, reach: number): Float32Array {
  const sums = new Float64Array(values.length + 1)
  for (let i = 0; i < values.length; i++) sums[i + 1] = sums[i] + values[i]
  return values.map((_, i) => {
    const [from, to] = [Math.max(0, i - reach), Math.min(values.length, i + reach + 1)]
    return (sums[to] - sums[from]) / (to - from)
  })
}

/** How far the beats are apart, in looks. */
function findPeriod(onsets: Float32Array): number | undefined {
  const [shortest, longest] = [FASTEST, SLOWEST].map((tempo) => (60 * HOPS_PER_SECOND) / tempo)
  if (onsets.length < 8 * longest) return undefined
  const soft = blur(onsets)
  const likeness = Array.from({ length: Math.ceil(4 * longest) + 2 }, (_, lag) => {
    let sum = 0
    for (let i = lag; i < soft.length; i++) sum += soft[i] * soft[i - lag]
    return sum / (soft.length - lag)
  })
  const at = (lag: number) => {
    const whole = Math.floor(lag)
    return likeness[whole] + (likeness[whole + 1] - likeness[whole]) * (lag - whole)
  }
  let best: { period: number; score: number } | undefined
  for (let period = shortest; period <= longest; period += 0.1) {
    const tempo = (60 * HOPS_PER_SECOND) / period
    const isUsual = Math.exp(-0.5 * (Math.log2(tempo / USUAL_TEMPO) / 0.7) ** 2)
    const score = isUsual * (at(period) + at(2 * period) + at(4 * period))
    if (!best || score > best.score) best = { period, score }
  }
  return best?.period
}

function blur(values: Float32Array): Float32Array {
  const get = (i: number) => values[i] ?? 0
  return values.map(
    (value, i) => 0.4 * value + 0.24 * (get(i - 1) + get(i + 1)) + 0.06 * (get(i - 2) + get(i + 2)),
  )
}

/** Finds the row of beats on which the most is heard, while they keep their distance. */
function followBeats(onsets: Float32Array, period: number): number[] {
  const soft = blur(onsets)
  const score = new Float64Array(soft.length)
  const previous = new Int32Array(soft.length).fill(-1)
  const [nearest, furthest] = [Math.round(period / 2), Math.round(period * 2)]
  const cost = Array.from({ length: furthest + 1 }, (_, distance) =>
    distance < nearest ? 0 : STEADINESS * Math.log(distance / period) ** 2,
  )
  for (let i = 0; i < soft.length; i++) {
    let best = 0
    for (let distance = nearest; distance <= Math.min(furthest, i); distance++) {
      const value = score[i - distance] - cost[distance]
      if (value <= best) continue
      best = value
      previous[i] = i - distance
    }
    score[i] = soft[i] + best
  }
  // The last beat is near the end, and each one knows the one before.
  let last = -1
  for (let i = Math.max(0, soft.length - furthest); i < soft.length; i++) {
    if (last < 0 || score[i] > score[last]) last = i
  }
  const beats: number[] = []
  for (let beat = last; beat >= 0; beat = previous[beat]) beats.push(beat)
  return beats.reverse()
}

/** Beats are more even than what is heard, so each one is put in line with those around it. */
function smooth(beats: number[]): number[] {
  const reach = 6
  return beats.map((_, i) => {
    const from = Math.max(0, i - reach)
    const around = beats.slice(from, i + reach + 1)
    const middle = (around.length - 1) / 2
    const mean = around.reduce((sum, beat) => sum + beat, 0) / around.length
    const slope =
      around.reduce((sum, beat, j) => sum + (j - middle) * (beat - mean), 0) /
      (around.reduce((sum, _, j) => sum + (j - middle) ** 2, 0) || 1)
    return Math.max(0, mean + slope * (i - from - middle))
  })
}

/**
 * How much more is heard on the beats and their quarters than between those. In speech, that
 * makes hardly any difference.
 */
function clarityOf(onsets: Float32Array, beats: number[]): number {
  const near = (place: number) => {
    const around = Math.round(place)
    return Math.max(...[-1, 0, 1].map((offset) => onsets[around + offset] ?? 0))
  }
  const heardAt = (parts: number[]) =>
    beats
      .slice(1)
      .flatMap((beat, i) => parts.map((part) => near(beats[i] + part * (beat - beats[i]))))
      .reduce((sum, value) => sum + value, 0)
  return heardAt([0, 0.25, 0.5, 0.75]) / (heardAt([0.125, 0.375, 0.625, 0.875]) + 1e-9)
}

/** The beat with the largest difference between what comes before and after it. */
function findDrop(beats: number[], loudness: Float32Array, bass: Float32Array): number | undefined {
  const perBeat = (values: Float32Array) => {
    const means = beats.map((beat, i) => {
      const [from, to] = [Math.round(beat), Math.round(beats[i + 1] ?? values.length)]
      const part = values.subarray(from, Math.max(from + 1, to))
      return part.reduce((sum, value) => sum + value, 0) / part.length
    })
    const highest = means.toSorted((a, b) => b - a)[Math.floor(means.length / 20)] || 1
    return means.map((mean) => Math.min(1, mean / highest))
  }
  const [loud, low] = [perBeat(loudness), perBeat(bass)]
  const mean = (values: number[], from: number, to: number) =>
    values.slice(from, to).reduce((sum, value) => sum + value, 0) / (to - from)
  const riseOf = (i: number, length: number) =>
    [loud, low].reduce(
      (sum, it) => sum + (mean(it, i, i + length) - mean(it, i - length, i)) / 2,
      0,
    )
  let best: { beat: number; rise: number } | undefined
  for (let i = DROP_BEATS; i <= beats.length - DROP_BEATS; i++) {
    // It stays loud, and the change comes at once.
    const rise = riseOf(i, DROP_BEATS) + 0.5 * riseOf(i, 2)
    if (rise > (best?.rise ?? MIN_DROP)) best = { beat: i, rise }
  }
  return best?.beat
}

/** Splits a sound into its frequencies, in place. The length is a power of two. */
function transform(real: Float32Array, imaginary: Float32Array): void {
  const size = real.length
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) [real[i], real[j]] = [real[j], real[i]]
  }
  for (let length = 2; length <= size; length *= 2) {
    const half = length / 2
    const step = size / length
    for (let i = 0; i < half; i++) {
      const [cos, sin] = [COSINES[i * step], SINES[i * step]]
      for (let a = i; a < size; a += length) {
        const b = a + half
        const x = real[b] * cos - imaginary[b] * sin
        const y = real[b] * sin + imaginary[b] * cos
        real[b] = real[a] - x
        imaginary[b] = imaginary[a] - y
        real[a] += x
        imaginary[a] += y
      }
    }
  }
}

const angle = (i: number) => (-2 * Math.PI * i) / WINDOW
const COSINES = Float32Array.from({ length: WINDOW / 2 }, (_, i) => Math.cos(angle(i)))
const SINES = Float32Array.from({ length: WINDOW / 2 }, (_, i) => Math.sin(angle(i)))
