import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Ffmpeg } from '../src/main/ffmpeg/ffmpeg.ts'
import { Songs } from '../src/main/library/songs.ts'
import { FFMPEG, hasFfmpeg } from './support/ffmpeg.ts'
import { makeSong as makeMusic, toWav } from './support/song.ts'

describe.skipIf(!hasFfmpeg)('songs', () => {
  const ffmpeg = new Ffmpeg(FFMPEG)
  let folder: string
  let songs: Songs
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'litepulse-'))
    songs = new Songs(join(folder, 'songs'), ffmpeg)
  })
  afterEach(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }))

  /** Two seconds of silence, then a tone for two seconds, and then the same twice as loud. */
  async function makeSong(name: string): Promise<string> {
    const file = join(folder, name)
    const tone = "aevalsrc='0.4*gte(t,2)*(1+gte(t,4))*sin(2*PI*440*t)':sample_rate=44100"
    await ffmpeg.run(['-f', 'lavfi', '-i', `${tone}:duration=6`, file])
    return file
  }

  it('measures how loud a song is', async () => {
    const { duration, loudness } = await songs.load(await makeSong('song.m4a'))
    expect(duration).toBeCloseTo(6, 1)
    expect(loudness[50]).toBe(0)
    expect(loudness[150] / 255).toBeCloseTo(0.5, 1)
    expect(loudness[250] / 255).toBeCloseTo(1, 1)
  })

  it('finds its beats', async () => {
    const file = join(folder, 'song.wav')
    await writeFile(file, toWav(makeMusic({ tempo: 120, start: 0.4, bars: 16, dropBar: 8 })))
    const { beats, drop } = await songs.load(file)
    expect(beats[11] - beats[10]).toBeCloseTo(0.5, 2)
    expect(drop).toBeCloseTo(16.4, 1)
    // A tone has none.
    expect((await songs.load(await makeSong('tone.wav'))).beats).toEqual([])
  })

  it('only keeps a copy of the current one', async () => {
    const [first, second] = [await makeSong('first.flac'), await makeSong('second.flac')]
    const { id } = await songs.load(first)
    const copy = await songs.pathOf(id)
    expect(copy && (await ffmpeg.run(['-i', copy, '-f', 'null', '-']))).toContain('48000 Hz')
    expect(await songs.load(first)).toMatchObject({ id })

    await songs.load(second)
    expect(await songs.pathOf(id)).toBeUndefined()
    expect(await readdir(join(folder, 'songs'))).toHaveLength(1)
  })

  it("says when a file isn't a song, and can try again", async () => {
    const file = join(folder, 'song.wav')
    await writeFile(file, 'This is not a song')
    await expect(songs.load(file)).rejects.toThrow()
    await rm(file)
    await makeSong('song.wav')
    expect((await songs.load(file)).duration).toBeCloseTo(6, 1)
  })
})
