import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TaskHistory } from '../src/main/games/aimlabs/taskHistory.ts'
import type { GameEvent } from '../src/shared/events.ts'
import { AimlabsHistory } from './support/aimlabsHistory.ts'

const IMAGE = { width: 0, height: 0, data: new Uint8Array() }
const HOUR = 60 * 60_000

/** How dates can be written, going by a time in milliseconds since 1970. */
const utc = (time: number) => new Date(time).toISOString()
const withoutZone = (time: number) => utc(time).slice(0, -1)

describe('the tasks in Aimlabs', () => {
  let home: string
  let game: AimlabsHistory
  let detector: TaskHistory
  /** The video began two minutes ago. */
  let videoStart: number

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), 'litepulse-'))
    videoStart = Date.now() - 120_000
    // The computer isn't in the time zone of UTC.
    vi.stubEnv('TZ', 'America/New_York')
  })
  afterEach(async () => {
    vi.unstubAllEnvs()
    game.close()
    await rm(home, { recursive: true, force: true, maxRetries: 5 })
  })

  /** What is found once a change of the file is over. */
  function look(): GameEvent[] {
    const now = (Date.now() - videoStart) / 1000
    // The picture is late, which must not matter.
    return [...detector.look(IMAGE, now - 3, now), ...detector.look(IMAGE, now - 3, now)]
  }

  function open(journal?: 'delete' | 'wal'): void {
    game = new AimlabsHistory(home, journal)
    game.add('gridshot', utc(videoStart - HOUR), utc(videoStart - HOUR + 60_000))
    detector = new TaskHistory(game.folder)
    expect(look()).toEqual([])
  }

  /** The player has finished a task that began and ended at these seconds of the video. */
  const play = (start: number, end: number, name = 'gridshot', write = utc) =>
    game.add(name, write(videoStart + start * 1000), write(videoStart + end * 1000))

  it.each(['delete', 'wal'] as const)('are found with their start and end (%s)', (journal) => {
    open(journal)
    play(10, 70)
    const [task, ...others] = look()
    expect(others).toEqual([])
    expect(task).toMatchObject({ kind: 'task', name: 'Gridshot' })
    expect(task.time).toBeCloseTo(10, 1)
    expect(task.end).toBeCloseTo(70, 1)
    expect(look()).toEqual([])

    play(80, 110, 'CsLevel.Somebody.Smooth T.AB12CD')
    play(112, 115, 'CsLevel.Somebody.Dots.EF34GH')
    expect(look()).toMatchObject([{ name: 'Smooth T…' }, { name: 'Dots' }])
    play(116, 118)
    expect(detector.flush()).toHaveLength(1)
  })

  it('are found no matter how their dates are written', () => {
    open()
    const inWords = (time: number) => new Date(time).toLocaleString('en-US')
    const local = (time: number) => withoutZone(time - 5 * HOUR).replace('T', ' ')
    const exact = (time: number) => `${withoutZone(time)}4567Z`
    const forms = [utc, exact, withoutZone, local, inWords]
    for (const [i, write] of forms.entries()) play(10 * i, 10 * i + 5, `${i}`, write)
    const tasks = look()
    expect(tasks.map((task) => task.name)).toEqual(['0', '1', '2', '3', '4'])
    for (const [i, { time, end = 0 }] of tasks.entries()) {
      // Some of them only have whole seconds.
      expect(Math.abs(time - 10 * i)).toBeLessThan(1.1)
      expect(Math.abs(end - time - 5)).toBeLessThan(0.1)
    }
  })

  it('leave out what happened before the video', () => {
    open()
    // This one was still going on when the video began.
    play(-30, 30)
    // Aimlabs has fetched an old result from another computer.
    play(-600, -540)
    const tasks = look()
    expect(tasks).toHaveLength(1)
    expect(tasks[0].time).toBe(0)
    expect(tasks[0].end).toBeCloseTo(30, 1)
  })

  it('can be read without getting in the way of the game', () => {
    open()
    play(10, 70)
    // Nobody else may use the file in the normal way until the game is done.
    game.run('BEGIN EXCLUSIVE')
    expect(look()).toHaveLength(1)
    game.run('COMMIT')
  })

  it('are found in the file of every account, and in the one from before there were accounts', () => {
    open()
    const current = game
    for (const account of ['FDA2', '']) {
      game = new AimlabsHistory(home, 'delete', account)
      play(-600, -540)
      play(10, 70, `${account}!`)
      // This file has just been added, so what is in it is new.
      expect(look()).toMatchObject([{ name: `${account}!` }])
      game.close()
    }
    game = current
    play(80, 110)
    expect(look()).toHaveLength(1)
  })

  it('are found even if the file of another account is broken', () => {
    const broken = new AimlabsHistory(home, 'delete', 'FDA0')
    broken.run('ALTER TABLE TaskData RENAME TO Something')
    broken.close()
    game = new AimlabsHistory(home)
    detector = new TaskHistory(game.folder)
    look()
    play(80, 110)
    expect(look()).toHaveLength(1)
    for (let i = 0; i < 5; i++) expect(look()).toEqual([])
  })

  it('can begin with the very first one', () => {
    detector = new TaskHistory(join(home, 'AppData/LocalLow/Statespace/aimlab_tb'))
    expect(look()).toEqual([])
    // It may also mean that Aimlabs keeps them somewhere else now.
    expect(() => detector.flush()).toThrow('no results')
    game = new AimlabsHistory(home)
    play(10, 70)
    expect(look()).toHaveLength(1)
  })

  it('are a problem once Aimlabs saves them in another way', () => {
    open()
    game.add('gridshot', 'half past ten', 'eleven')
    expect(look).toThrow(/unknown way: .*taskName: 'gridshot'.*half past ten/)
    play(10, 70)
    expect(look()).toHaveLength(1)

    game.run('ALTER TABLE TaskData RENAME TO Something')
    // It could be just a bad moment.
    expect(look()).toEqual([])
    expect(look()).toEqual([])
    expect(look).toThrow('no such table')
  })
})
