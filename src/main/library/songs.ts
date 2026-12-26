import { randomUUID } from 'node:crypto'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { LOUDNESS_RATE, type Song } from '../../shared/montage.ts'
import type { Ffmpeg } from '../ffmpeg/ffmpeg.ts'
import { BEAT_RATE, findRhythm } from './beats.ts'

/** Nobody needs more of a song, in seconds. */
const LONGEST = 30 * 60

/** Nor its beats after this many seconds, because it takes a moment to find them. */
const LONGEST_RHYTHM = 10 * 60

const SAMPLES_PER_VALUE = BEAT_RATE / LOUDNESS_RATE

/**
 * Lets the window play the song of a montage. It gets a copy in which it can jump to any place
 * exactly, unlike in most formats for music. There is never more than one.
 */
export class Songs {
  private readonly folder: string
  private readonly ffmpeg: Ffmpeg
  private current: { file: string; song: Promise<Song> } | undefined

  /** @param folder Only for the copies. Whatever is left in it from last time gets deleted. */
  constructor(folder: string, ffmpeg: Ffmpeg) {
    this.folder = folder
    this.ffmpeg = ffmpeg
    void this.deleteCopies()
  }

  load(file: string): Promise<Song> {
    if (this.current?.file === file) return this.current.song
    const song = this.copy(file)
    this.current = { file, song }
    // The player may be able to do something about it, and then try again.
    song.catch(() => {
      this.current = undefined
    })
    return song
  }

  /** Where the window finds a song that it knows the ID of. */
  async pathOf(id: string): Promise<string | undefined> {
    const song = await this.current?.song.catch(() => undefined)
    return song?.id === id ? join(this.folder, `${id}.wav`) : undefined
  }

  private async copy(file: string): Promise<Song> {
    await this.deleteCopies()
    await mkdir(this.folder, { recursive: true })
    const id = randomUUID()
    const samples: Buffer[] = []
    await this.ffmpeg.run(
      [
        ...['-t', `${LONGEST}`, '-i', file],
        ...['-map', '0:a:0', '-ac', '2', '-ar', '48000', join(this.folder, `${id}.wav`)],
        ...['-map', '0:a:0', '-ac', '1', '-ar', `${BEAT_RATE}`, '-f', 's16le', 'pipe:1'],
      ],
      { onOutput: (data) => samples.push(data) },
    )
    const sound = Buffer.concat(samples)
    const loudness = measure(sound)
    const length = Math.min(Math.floor(sound.length / 2), LONGEST_RHYTHM * BEAT_RATE)
    const rhythm = await findRhythm(
      Float32Array.from({ length }, (_, i) => sound.readInt16LE(2 * i) / 32_768),
    )
    return { id, duration: loudness.length / LOUDNESS_RATE, loudness, ...rhythm }
  }

  /** Windows can refuse to delete a file that is still open, but there is always a next time. */
  private async deleteCopies(): Promise<void> {
    await rm(this.folder, { recursive: true, force: true }).catch(() => {})
  }
}

/** The loudest place of the song gets 255, and silence 0. */
function measure(samples: Buffer): Uint8Array {
  const amount = Math.floor(samples.length / 2)
  const values = Array.from({ length: Math.ceil(amount / SAMPLES_PER_VALUE) }, (_, i) => {
    const end = Math.min(amount, (i + 1) * SAMPLES_PER_VALUE)
    let sum = 0
    for (let j = i * SAMPLES_PER_VALUE; j < end; j++) sum += samples.readInt16LE(2 * j) ** 2
    return Math.sqrt(sum / SAMPLES_PER_VALUE)
  })
  const highest = values.reduce((most, value) => Math.max(most, value), 1)
  return Uint8Array.from(values, (value) => Math.round((255 * value) / highest))
}
