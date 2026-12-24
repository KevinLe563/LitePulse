import { describe, expect, it } from 'vitest'
import tarkov from '../src/main/games/tarkov/index.ts'
import { readKillTimes } from '../src/main/games/tarkov/killList.ts'
import { Screen } from '../src/main/games/tarkov/screen.ts'
import type { GameEvent } from '../src/shared/events.ts'
import { drawRaid, type RaidPage } from './support/raid.ts'

/** A page and how many seconds it stays. */
type Scene = [seconds: number, page: RaidPage]

/** Every raid in here ends 100 seconds after the first page. */
const END = 100

const loading = (text: string, percent?: number, isFrozen = false): RaidPage => ({
  shows: 'loading',
  text,
  percent,
  isFrozen,
})
const show = (shows: 'game' | 'black' | 'countdown' | 'survived' | 'dead'): RaidPage => ({ shows })
const kills = (...times: string[]): RaidPage => ({ shows: 'kills', times })

/** The game loads a map and connects to a server, which takes 10 seconds. */
const CONNECTING: Scene[] = [
  [1, show('game')],
  [4, loading('LOADING MAP', 50)],
  [2, loading('MATCHING')],
  [3, loading('LOADING OBJECTS', 50)],
]
const COUNTDOWN: Scene[] = [
  [9, show('countdown')],
  [1, show('black')],
]

/** Plays until everything is black, and then shows these pages. */
function finish(scenes: Scene[], after: Scene[]): GameEvent[] {
  const before = scenes.reduce((sum, [seconds]) => sum + seconds, 0)
  return watch([
    ...scenes,
    [END - before, show('game')],
    [6, show('black')],
    ...after,
    [5, show('game')],
  ])
}

function watch(scenes: Scene[]): GameEvent[] {
  const detector = tarkov.createDetector()
  const events: GameEvent[] = []
  let time = 0
  let end = 0
  for (const [seconds, page] of scenes) {
    end += seconds
    for (; time < end; time += 1 / tarkov.looksPerSecond) {
      events.push(...detector.look(drawRaid(page, time), time, time))
    }
  }
  return [...events, ...detector.flush()]
}

/** The kinds of the events, with their times as whole seconds. */
const round = (events: GameEvent[]) => events.map(({ kind, time }) => [kind, Math.round(time)])

describe('events in Escape from Tarkov', () => {
  it('places the kills from when the game waited for the other players', () => {
    const raid: Scene[] = [
      ...CONNECTING,
      // It waits after 10 seconds.
      [5, loading('AWAITING')],
      [5, loading('OTHER PLAYERS', 50)],
      ...COUNTDOWN,
    ]
    const list = kills('00:00:29', '00:00:59', '00:01:14')
    const events = finish(raid, [
      [2, show('dead')],
      [1, list],
    ])
    expect(round(events)).toEqual([
      ['kill', 40],
      ['kill', 70],
      ['kill', 85],
      ['death', 99],
    ])
  })

  it('also knows that moment when all players are there at once', () => {
    const raid: Scene[] = [
      ...CONNECTING,
      [2, loading('SYNCHRONIZING', 100)],
      [5, loading('OTHER PLAYERS', 50)],
      ...COUNTDOWN,
    ]
    const events = finish(raid, [
      [2, show('survived')],
      [1, kills('00:00:29')],
    ])
    expect(round(events)).toEqual([['kill', 40]])
  })

  it('joins raids that have already begun', () => {
    const raid: Scene[] = [...CONNECTING, [9, loading('AWAITING')], [1, show('black')]]
    const events = finish(raid, [
      [2, show('survived')],
      [1, kills('00:00:29')],
    ])
    expect(round(events)).toEqual([['kill', 40]])
  })

  it('goes by the moment when the game freezes in raids without a server', () => {
    const raid: Scene[] = [
      [1, show('game')],
      [1, loading('CACHING')],
      [4, loading('LOADING MAP', 50)],
      [2, loading('STARTING LOCAL')],
      // It is over after 10.5 seconds.
      [2.5, loading('STARTING LOCAL', undefined, true)],
      [4.5, loading('STARTING LOCAL')],
      ...COUNTDOWN,
    ]
    const events = finish(raid, [
      [2, show('survived')],
      [1, kills('00:00:29')],
    ])
    expect(round(events)).toEqual([['kill', 40]])
  })

  it('leaves out the kills when something has hidden that moment', () => {
    const raid: Scene[] = [
      ...CONNECTING,
      [3, show('game')],
      [2, loading('AWAITING')],
      [5, loading('OTHER PLAYERS', 50)],
      ...COUNTDOWN,
    ]
    const events = finish(raid, [
      [2, show('dead')],
      [1, kills('00:00:29')],
    ])
    expect(round(events)).toEqual([['death', 99]])
  })

  it('adds kills when the player scrolls or comes back', () => {
    const raid: Scene[] = [...CONNECTING, [9, loading('AWAITING')], [1, show('black')]]
    const events = finish(raid, [
      [2, show('survived')],
      [1, kills('00:00:29', '00:00:34')],
      [1, kills('00:00:34', '00:00:39')],
      [5, show('game')],
      [1, kills('00:00:39', '00:00:49', '00:00:49')],
    ])
    expect(round(events)).toEqual([
      ['kill', 40],
      ['kill', 45],
      ['kill', 50],
      ['kill', 60],
      ['kill', 60],
    ])
  })

  it('leaves out the kills when a raid goes on in another map', () => {
    const raid: Scene[] = [...CONNECTING, [9, loading('AWAITING')], [1, show('black')]]
    const events = finish(
      [...raid, [20, show('game')], ...raid],
      [
        [2, show('survived')],
        [1, kills('00:00:19')],
      ],
    )
    expect(events).toEqual([])
  })

  it('starts anew with every raid', () => {
    const raid: Scene[] = [...CONNECTING, [9, loading('AWAITING')], [1, show('black')]]
    const once: Scene[] = [
      ...raid,
      [20, show('game')],
      [6, show('black')],
      [1, show('survived')],
      [1, kills('00:00:14')],
      [5, show('game')],
    ]
    expect(round(watch([...once, ...once]))).toEqual([
      ['kill', 25],
      ['kill', 78],
    ])
  })
})

describe('readKillTimes', () => {
  const read = (...times: string[]) =>
    readKillTimes(new Screen(drawRaid({ shows: 'kills', times }, 0)))

  it('reads every digit', () => {
    const times = ['00:12:34', '00:56:07', '00:08:59', '01:23:46', '00:47:18', '00:39:20']
    expect(read(...times)).toEqual([754, 3367, 539, 5026, 2838, 2360])
  })

  it('finds nothing elsewhere', () => {
    expect(read()).toEqual([])
    expect(readKillTimes(new Screen(drawRaid(show('game'), 0)))).toEqual([])
  })
})
