import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Ffmpeg } from '../src/main/ffmpeg/ffmpeg.ts'
import { Library } from '../src/main/library/library.ts'
import type { Video } from '../src/shared/library.ts'
import { findExpired, planCleanup, type StorageRules, totalSize } from '../src/shared/storage.ts'

const video = (id: string, changes: Partial<Video> = {}): Video => ({
  id,
  kind: 'clip',
  file: `Clips/${id}.mp4`,
  title: id,
  game: 'valorant',
  createdAt: Number(id),
  duration: 10,
  size: 10,
  starred: false,
  events: [],
  ...changes,
})

const FOREVER = { clip: 0, recording: 0 }

describe('findExpired', () => {
  const DAY = 24 * 60 * 60_000
  const now = 100 * DAY
  const old = (id: string, days: number, changes: Partial<Video> = {}) =>
    video(id, { createdAt: now - days * DAY, ...changes })
  const find = (videos: Video[], clip: number, recording: number) =>
    findExpired(videos, { cap: 0, recordingsFirst: false, keepDays: { clip, recording } }, now).map(
      ({ id }) => id,
    )

  it('has a time for clips and another one for recordings', () => {
    const videos = [
      old('new clip', 6.9),
      old('old clip', 7),
      old('new recording', 2, { kind: 'recording' }),
      old('old recording', 4, { kind: 'recording' }),
    ]
    expect(find(videos, 7, 3)).toEqual(['old clip', 'old recording'])
    expect(find(videos, 0, 3)).toEqual(['old recording'])
    expect(find(videos, 0, 0)).toEqual([])
  })

  it('leaves starred videos alone, the one being recorded, and files that have just been added', () => {
    const videos = [
      old('starred', 50, { starred: true }),
      old('recording', 50, { kind: 'recording', unfinished: true }),
      old('added', 50, { addedAt: now - DAY }),
    ]
    expect(find(videos, 7, 7)).toEqual([])
  })
})

describe('planCleanup', () => {
  const plan = (videos: Video[], cap: number, recordingsFirst = false) =>
    planCleanup(videos, { cap, recordingsFirst, keepDays: FOREVER }).map((v) => v.id)

  it('deletes the oldest videos until the rest fits', () => {
    const videos = [video('3'), video('1'), video('4'), video('2')]
    expect(plan(videos, 40)).toEqual([])
    expect(plan(videos, 39)).toEqual(['1'])
    expect(plan(videos, 20)).toEqual(['1', '2'])
  })

  it('never deletes starred videos or the one being recorded', () => {
    const videos = [
      video('1', { starred: true }),
      video('2'),
      video('3', { unfinished: true, size: 100 }),
    ]
    expect(plan(videos, 50)).toEqual(['2'])
  })

  it('can delete full recordings before clips', () => {
    const videos = [
      video('1'),
      video('2', { kind: 'recording' }),
      video('3', { kind: 'recording' }),
    ]
    expect(plan(videos, 20)).toEqual(['1'])
    expect(plan(videos, 20, true)).toEqual(['2'])
    expect(plan(videos, 5, true)).toEqual(['2', '3', '1'])
  })
})

describe('Library', () => {
  let folder: string
  // These tests use files that aren't videos, so there is no need for the real FFmpeg.
  const open = async (
    rules: StorageRules = { cap: 1e9, recordingsFirst: false, keepDays: FOREVER },
  ) => {
    const ffmpeg = new Ffmpeg('no-ffmpeg-here')
    const library = new Library({ folder, ffmpeg, rules: () => rules })
    await library.load()
    return library
  }
  const addClip = async (library: Library, createdAt: number, bytes = 100) => {
    const file = library.newFile('clip', `Clip ${createdAt}`)
    await writeFile(join(folder, file), Buffer.alloc(bytes))
    const details = { kind: 'clip', file, title: 'Kill', game: 'valorant', createdAt } as const
    return library.add({ ...details, duration: 5, events: [{ kind: 'kill', time: 2 }] })
  }

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'litepulse-'))
  })
  afterEach(() => rm(folder, { recursive: true, force: true }))

  it('remembers videos and stars after a restart', async () => {
    const library = await open()
    const clip = await addClip(library, 1000)
    await library.update(clip.id, { starred: true, title: 'Ace' })

    const again = await open()
    expect(again.list()).toEqual([{ ...clip, starred: true, title: 'Ace' }])
    expect(totalSize(again.list())).toBe(100)
  })

  it('forgets videos whose file is gone, and clears up unfinished files', async () => {
    const library = await open()
    const clip = await addClip(library, 1000)
    await rm(library.pathOf(clip))
    const leftover = join(folder, 'Clips', '.0b0f4a7e-6a55-4c5b-9f0b-6f7e6a3c1d2e.mp4')
    await writeFile(leftover, 'half a clip')

    const again = await open()
    expect(again.list()).toEqual([])
    expect(await readdir(join(folder, '.litepulse'))).toEqual([])
    expect(existsSync(leftover)).toBe(false)
  })

  it('deletes the oldest unstarred clips to stay under the cap', async () => {
    const library = await open({ cap: 250, recordingsFirst: false, keepDays: FOREVER })
    const first = await addClip(library, 1000)
    await library.update(first.id, { starred: true })
    const second = await addClip(library, 2000)
    const third = await addClip(library, 3000)
    expect(library.list().map((v) => v.id)).toEqual([third.id, first.id])
    expect(existsSync(library.pathOf(second))).toBe(false)
  })

  it('deletes clips once their time is over', async () => {
    const keepDays = { clip: 7, recording: 0 }
    const library = await open({ cap: 1e9, recordingsFirst: false, keepDays })
    const old = await addClip(library, 1000)
    const recent = await addClip(library, Date.now())
    await library.removeExpired()
    expect(library.list()).toEqual([recent])
    expect(existsSync(library.pathOf(old))).toBe(false)
  })

  it('keeps a video in the list when its file cannot be deleted', async () => {
    const library = await open()
    const clip = await addClip(library, 1000)
    const refuse = () => Promise.reject(new Error('The file is in use.'))
    await expect(library.remove(clip.id, refuse)).rejects.toThrow('in use')
    expect(library.get(clip.id)).toBeDefined()
  })

  it('keeps a video whose game it does not know', async () => {
    const library = await open()
    const clip = await addClip(library, 1000)
    // A newer version of LitePulse may have more games.
    const details = join(folder, '.litepulse', `${clip.id}.json`)
    await writeFile(details, JSON.stringify({ ...clip, game: 'chess' }))
    expect((await open()).list()).toEqual([{ ...clip, game: undefined }])
  })

  it('keeps montages from earlier versions among the clips', async () => {
    await open()
    const old = { ...video('1', { file: 'Montages/Best of.mp4', starred: true }), kind: 'montage' }
    await mkdir(join(folder, 'Montages'))
    await writeFile(join(folder, old.file), 'x')
    await writeFile(join(folder, '.litepulse', '1.json'), JSON.stringify(old))
    const library = await open()
    expect(library.list()).toEqual([{ ...old, kind: 'clip' }])
    await library.update('1', { title: 'Best of 2026' })
    expect((await open()).list()).toMatchObject([{ kind: 'clip', title: 'Best of 2026' }])
  })

  it('picks file names that are free and allowed on Windows', async () => {
    const library = await open()
    await addClip(library, 1000)
    expect(library.newFile('clip', 'Clip 1000')).toBe('Clips/Clip 1000 (2).mp4')
    expect(library.newFile('clip', 'Clip 1000')).toBe('Clips/Clip 1000 (3).mp4')
    expect(library.newFile('recording', 'a: <b>?')).toBe('Recordings/a- -b--.mp4')
  })
})
