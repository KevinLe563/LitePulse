import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Ffmpeg } from '../src/main/ffmpeg/ffmpeg.ts'
import { EMPTY_PACK, type GamePack } from '../src/main/games/detector.ts'
import valorant from '../src/main/games/valorant/index.ts'
import { Library } from '../src/main/library/library.ts'
import { timeKills } from '../src/main/library/timeKills.ts'
import type { GameEvent } from '../src/shared/events.ts'
import { FFMPEG, hasFfmpeg, type MatchRow, makeMatch } from './support/ffmpeg.ts'

const ROWS: MatchRow[] = [
  { at: 2, killer: 'me', victim: 'enemy' },
  { at: 2.4, killer: 'teammate', victim: 'enemy' },
  { at: 4.1, killer: 'me', victim: 'enemy', names: [90, 130] },
]

describe.skipIf(!hasFfmpeg)('the exact time of a kill', () => {
  const ffmpeg = new Ffmpeg(FFMPEG)
  let folder: string
  let library: Library
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'litepulse-'))
    library = new Library({ folder, ffmpeg, rules: () => ({ cap: 1e12, recordingsFirst: false }) })
    await library.load()
  })
  afterEach(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }))

  async function addClip(events: GameEvent[], rows: MatchRow[] = ROWS) {
    const file = library.newFile('clip', 'Double kill')
    await makeMatch(join(folder, file), 8, rows)
    const details = { file, title: 'Double kill', game: 'valorant' as const, createdAt: 0 }
    return library.add({ kind: 'clip', ...details, duration: 8, events })
  }
  const timeWith = (id: string, pack: GamePack) =>
    timeKills(id, { ffmpeg, library, loadPack: () => Promise.resolve(pack) })

  it('comes from the picture, and is remembered', async () => {
    const { id } = await addClip([
      { kind: 'kill', time: 2.1 },
      { kind: 'death', time: 3 },
      { kind: 'kill', time: 4, headshot: true },
      // Nothing can be seen of this one.
      { kind: 'kill', time: 7 },
    ])
    const events = await timeWith(id, valorant)
    expect(events.map(({ kind }) => kind)).toEqual(['kill', 'death', 'kill', 'kill'])
    expect(events[2].headshot).toBe(true)
    const [first, death, second, unseen] = events.map(({ time }) => time)
    expect(Math.abs(first - 2)).toBeLessThan(0.03)
    expect(Math.abs(second - 4.1)).toBeLessThan(0.03)
    expect([death, unseen]).toEqual([3, 7])

    expect(library.get(id)).toMatchObject({ events, isExact: true })
    const again = timeKills(id, {
      ...{ ffmpeg, library },
      loadPack: () => Promise.reject(new Error('It looks again')),
    })
    expect(await again).toEqual(events)
  })

  it("isn't mixed up with the one right before or after it", async () => {
    const rows: MatchRow[] = [
      { at: 2, killer: 'me', victim: 'enemy' },
      { at: 2.2, killer: 'me', victim: 'enemy', names: [90, 130] },
    ]
    for (const error of [-0.12, 0.12]) {
      const known = rows.map(({ at }) => ({ kind: 'kill' as const, time: at + error }))
      const { id } = await addClip(known, rows)
      const [first, second] = await timeWith(id, valorant)
      expect(Math.abs(first.time - 2)).toBeLessThan(0.03)
      expect(Math.abs(second.time - 2.2)).toBeLessThan(0.03)
    }
  })

  it('stays as it is for games that tell what happens themselves', async () => {
    const known: GameEvent[] = [{ kind: 'kill', time: 2.1 }]
    const { id } = await addClip(known)
    expect(await timeWith(id, EMPTY_PACK)).toEqual(known)
    expect(library.get(id)?.isExact).toBeUndefined()
    expect(await timeWith('gone', valorant)).toEqual([])
  })
})
