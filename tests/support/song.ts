import { BEAT_RATE } from '../../src/main/library/beats.ts'

interface SongPlan {
  tempo: number
  /** When the first beat is, in seconds. */
  start: number
  bars: number
  /** The bar with which the loud part begins. */
  dropBar?: number
  /** How much of it is just noise. */
  noise?: number
}

/** Makes a song with a kick on every beat, hats in between, and a tune on top. */
export function makeSong({ tempo, start, bars, dropBar, noise = 0.01 }: SongPlan): Float32Array {
  const beat = 60 / tempo
  const random = createRandom()
  const samples = new Float32Array(Math.ceil((start + bars * 4 * beat + 0.5) * BEAT_RATE))
  for (let i = 0; i < samples.length; i++) samples[i] = noise * random()

  const play = (at: number, length: number, sound: (time: number) => number) => {
    const from = Math.round(at * BEAT_RATE)
    const end = Math.min(samples.length, from + Math.round(length * BEAT_RATE))
    for (let i = from; i < end; i++) samples[i] += sound((i - from) / BEAT_RATE)
  }
  const tone = (pitch: number, time: number) => Math.sin(2 * Math.PI * pitch * time)
  for (let i = 0; i < bars * 4; i++) {
    const at = start + i * beat
    const isLoud = dropBar === undefined || i >= 4 * dropBar
    const pitch = [440, 523, 392, 466][Math.floor(i / 4) % 4]
    play(at, 0.3, (time) => 0.05 * tone(pitch, time) * Math.exp(-time / 0.15))
    play(at, 0.3, (time) => (isLoud ? 0.6 : 0.08) * tone(55, time) * Math.exp(-time / 0.08))
    play(at + beat / 2, 0.05, (time) => 0.08 * random() * Math.exp(-time / 0.015))
  }
  return samples
}

/** Random numbers from -1 to 1 that are the same every time. */
export function createRandom(): () => number {
  let state = 1
  return () => {
    state = (state * 48_271) % 2_147_483_647
    return (2 * state) / 2_147_483_647 - 1
  }
}

/** The song as the contents of a WAV file. */
export function toWav(samples: Float32Array): Buffer {
  const file = Buffer.alloc(44 + 2 * samples.length)
  file.write('RIFF', 0)
  file.writeUInt32LE(file.length - 8, 4)
  file.write('WAVEfmt ', 8)
  file.writeUInt32LE(16, 16)
  file.writeUInt16LE(1, 20)
  file.writeUInt16LE(1, 22)
  file.writeUInt32LE(BEAT_RATE, 24)
  file.writeUInt32LE(2 * BEAT_RATE, 28)
  file.writeUInt16LE(2, 32)
  file.writeUInt16LE(16, 34)
  file.write('data', 36)
  file.writeUInt32LE(2 * samples.length, 40)
  for (const [i, sample] of samples.entries()) {
    file.writeInt16LE(Math.round(32_767 * Math.max(-1, Math.min(1, sample))), 44 + 2 * i)
  }
  return file
}
