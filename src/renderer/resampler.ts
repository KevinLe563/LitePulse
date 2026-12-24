/** How many samples to each side count for a new one, at the lower of the two rates. */
const REACH = 16

/**
 * Changes the sampling rate of sound, for sound cards that don't run at 48 kHz. Each new
 * sample is made from the ones around its place, weighted so that no tones are added.
 */
export class Resampler {
  /** The new samples are `up / down` old ones apart. */
  private readonly up: number
  private readonly down: number
  private readonly reach: number
  /** The weights for each of the `down` places that a new sample can have between two old ones. */
  private readonly weights: Float32Array[]
  /** The end of what came before, for each channel. */
  private before: Float32Array[]
  /** How far the next new sample lies after the start of `before`, times `down`. */
  private place: number

  constructor(from: number, to: number, channels: number) {
    const divisor = greatestDivisor(from, to)
    this.up = from / divisor
    this.down = to / divisor
    const share = Math.min(1, to / from)
    this.reach = Math.ceil(REACH / share)
    this.weights = Array.from({ length: this.down }, (_, i) => this.weigh(i / this.down, share))
    this.before = Array.from({ length: channels }, () => new Float32Array(this.reach - 1))
    this.place = (this.reach - 1) * this.down
  }

  /**
   * Takes the next samples of each channel. Returns the new ones, and how many of the old
   * samples the first new one lies after the first old one. It can also lie before it.
   */
  add(samples: Float32Array[]): { samples: Float32Array[]; start: number } {
    const { up, down, reach, weights } = this
    const all = samples.map((channel, i) => join(this.before[i], channel))
    const start = this.place / down - this.before[0].length
    const last = all[0].length - reach - 1
    const count = Math.max(0, Math.floor((last * down + down - 1 - this.place) / up) + 1)
    const result = all.map((channel) => {
      const made = new Float32Array(count)
      for (let i = 0; i < count; i++) {
        const place = this.place + i * up
        const weight = weights[place % down]
        const first = Math.floor(place / down) - reach + 1
        let sum = 0
        for (let k = 0; k < weight.length; k++) sum += weight[k] * channel[first + k]
        made[i] = sum
      }
      return made
    })
    this.place += count * up
    const done = Math.floor(this.place / down) - reach + 1
    this.before = all.map((channel) => channel.slice(done))
    this.place -= done * down
    return { samples: result, start }
  }

  /** The weights for a new sample that lies `offset` after an old one. */
  private weigh(offset: number, share: number): Float32Array {
    const { reach } = this
    const weights = Float32Array.from({ length: 2 * reach }, (_, k) => {
      const distance = k - reach + 1 - offset
      const window = Math.cos((Math.PI / 2) * (distance / reach)) ** 2
      return sinc(distance * share) * window
    })
    const sum = weights.reduce((a, b) => a + b)
    return weights.map((weight) => weight / sum)
  }
}

const sinc = (x: number) => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x))

const greatestDivisor = (a: number, b: number): number => (b === 0 ? a : greatestDivisor(b, a % b))

function join(a: Float32Array, b: Float32Array): Float32Array {
  const result = new Float32Array(a.length + b.length)
  result.set(a)
  result.set(b, a.length)
  return result
}
