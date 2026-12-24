import { describe, expect, it } from 'vitest'
import valorant from '../src/main/games/valorant/index.ts'
import type { Row } from '../src/main/games/valorant/killFeed.ts'
import { KillFeedTracker, REPORT_DELAY } from '../src/main/games/valorant/tracker.ts'
import type { GameEvent } from '../src/shared/events.ts'
import { drawFeed, type FeedRow, type FeedScene } from './support/feed.ts'

const LOOK = 1 / valorant.looksPerSecond
/** How long a row stays in the feed, and how long its place stays empty after that. */
const ROW_LIFETIME = 4.97
const EMPTY_TIME = 0.45

const KILL: FeedRow = { killer: 'me', victim: 'enemy' }
const DEATH: FeedRow = { killer: 'enemy', victim: 'me' }
const OTHER: FeedRow = { killer: 'teammate', victim: 'enemy' }

/** What was found, such as "kill 1.9". */
const describeAll = (events: GameEvent[]) =>
  events.map(({ kind, time, headshot }) => {
    return `${headshot ? 'headshot ' : ''}${kind} ${time.toFixed(1)}`
  })

interface Match {
  feed: Array<FeedRow & { at: number }>
  seconds: number
  /** What else shows at some time. */
  scene?: (time: number) => Partial<FeedScene>
  /** The time that the feed shows, which can stand still. */
  feedTime?: (time: number) => number
}

/** Plays a match in which rows enter the feed at some time, and leave after five seconds. */
function play({ feed, seconds, scene, feedTime = (time) => time }: Match): string[] {
  const detector = valorant.createDetector()
  const events: GameEvent[] = []
  for (let time = 0; time < seconds; time += LOOK) {
    const now = feedTime(time)
    const rows = feed
      .filter(({ at }) => now >= at && now < at + ROW_LIFETIME + EMPTY_TIME)
      .map((row) => (now < row.at + ROW_LIFETIME ? row : undefined))
    const found = detector.look(drawFeed({ rows, ...scene?.(time) }), time, time)
    // Clips count on this.
    for (const event of found) expect(time - event.time).toBeLessThan(REPORT_DELAY)
    events.push(...found)
  }
  return describeAll([...events, ...detector.flush()])
}

/** Random, but the same every time. */
function createRandom(seed = 1) {
  const next = () => {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0
    return seed / 2 ** 32
  }
  return {
    chance: (share: number) => next() < share,
    between: (from: number, to: number) => from + next() * (to - from),
    pick: <T>(choices: readonly T[]) => choices[Math.floor(next() * choices.length)],
  }
}

describe('the kill feed', () => {
  it('has one event for each row of the player, at the time it came in', () => {
    const feed = [
      { at: 1.9, ...KILL, headshot: true },
      { at: 3.9, ...OTHER },
      { at: 4.9, ...KILL, names: [90, 130] as [number, number] },
      { at: 8.9, ...DEATH },
    ]
    const found = play({ feed, seconds: 18 })
    expect(found).toEqual(['headshot kill 1.9', 'kill 4.9', 'death 8.9'])
  })

  it('has two events for two kills of the same enemy', () => {
    const twice = (...times: number[]) => times.map((at) => ({ at, ...KILL }))
    expect(play({ feed: twice(0.9, 2.1), seconds: 10 })).toEqual(['kill 0.9', 'kill 2.1'])
    expect(play({ feed: twice(0.9, 7.9), seconds: 16 })).toEqual(['kill 0.9', 'kill 7.9'])
  })

  it('has every kill at its time when graphs cover the fourth row', () => {
    const names = [80, 60, 130, 28]
    const feed = [0.3, 1.9, 2.1, 2.9].map((at, i) => {
      return { at, ...KILL, names: [110, names[i]] as [number, number] }
    })
    const found = play({ feed, seconds: 10, scene: () => ({ hasGraphs: true }) })
    expect(found).toEqual(['kill 0.3', 'kill 1.9', 'kill 2.1', 'kill 2.9'])
  })

  it('has a death at its time when the screen turns red first', () => {
    const scene = (time: number) => ({ isEdgeRed: time > 0.9 && time < 1.7 })
    expect(play({ feed: [{ at: 0.9, ...DEATH }], seconds: 8, scene })).toEqual(['death 0.9'])
  })

  it('has every death at its time when the player dies again and again', () => {
    const feed = [0.9, 3.5, 6.1, 8.7].map((at) => ({ at, ...DEATH }))
    const scene = (time: number) => ({
      isEdgeRed: feed.some(({ at }) => time > at && time < at + 0.8),
    })
    const found = play({ feed, seconds: 15, scene })
    expect(found).toEqual(['death 0.9', 'death 3.5', 'death 6.1', 'death 8.7'])
  })

  it('has every event once when rows stay longer at the end of a match', () => {
    const feed = [
      { at: 0.9, ...DEATH },
      { at: 2.1, ...OTHER },
      { at: 4.7, ...DEATH },
    ]
    const feedTime = (time: number) => (time < 14 ? Math.min(time, 5) : time)
    expect(play({ feed, seconds: 16, feedTime })).toEqual(['death 0.9', 'death 4.7'])
  })

  it('has every event when the feed is emptied early', () => {
    const feed = [
      { at: 0.9, ...KILL },
      { at: 1.5, ...DEATH },
      { at: 7.1, ...KILL },
    ]
    const scene = (time: number) => (time > 3 && time < 7 ? { rows: [] } : {})
    const found = play({ feed, seconds: 13, scene })
    expect(found).toEqual(['kill 0.9', 'death 1.5', 'kill 7.1'])
  })

  it('has the events whose rows are still showing when the recording ends', () => {
    expect(play({ feed: [{ at: 0.9, ...KILL }], seconds: 3 })).toEqual(['kill 0.9'])
  })

  it('has every event at its time in any fight', () => {
    const { chance, between, pick } = createRandom()
    const mistakes: number[] = []
    for (let fight = 0; fight < 1000; fight++) {
      // Names decide where the arrow is. Some are equally long.
      const names = Array.from({ length: 5 }, () => pick([640, 700, 702, 760, 790]))
      let now = 1
      const feed = Array.from({ length: 8 }, () => {
        now += chance(0.1) ? between(0, 0.1) : between(0.1, 2.5)
        const kind = pick(['kill', 'death', undefined, undefined] as const)
        const isByTeam = kind === undefined ? chance(0.5) : kind === 'kill'
        const arrow = kind === 'death' ? 732 : pick(names)
        // The screen turns red when the player dies, which hides the frame.
        const knownFrom = now + (kind === 'death' ? between(0, 0.8) : 0)
        return { at: now, kind, isByTeam, arrow, knownFrom }
      })

      const tracker = new KillFeedTracker()
      const events: GameEvent[] = []
      for (let time = 0; time < now + 6; time += between(0.2, 0.217)) {
        const rows: Row[] = []
        const inFeed = feed.filter(({ at }) => time > at && time < at + ROW_LIFETIME + EMPTY_TIME)
        for (const [place, { at, kind, isByTeam, arrow, knownFrom }] of inFeed.entries()) {
          if (time > at + ROW_LIFETIME) continue
          // Once it's clear whose row it is, it doesn't have to be readable all the time.
          const isKnown = time > knownFrom + 0.3
          if (isKnown && chance(0.02)) continue
          const own = kind && time > knownFrom && !(isKnown && chance(0.03))
          rows.push({
            y: 37 + 39 * place + pick([-1, 0, 1]),
            arrow: arrow + pick([-2, 0, 0, 0, 2]),
            isByTeam,
            own: own ? { kind, x: arrow - 200, headshot: false } : undefined,
          })
        }
        events.push(...tracker.add(rows, time))
      }
      events.push(...tracker.flush())

      const expected = feed.filter(({ kind }) => kind)
      const found = events.sort((a, b) => a.time - b.time)
      expect(found.map(({ kind }) => kind)).toEqual(expected.map(({ kind }) => kind))
      mistakes.push(...expected.map(({ at }, i) => Math.abs(found[i].time - at)))
    }
    // A row can be mistaken for one with an equally long name that can't be read at that moment.
    const rate = mistakes.filter((mistake) => mistake > 0.11).length / mistakes.length
    expect(rate).toBeLessThan(0.001)
  })

  it('has nothing for something that only flashes by', () => {
    const scene = (time: number) => (time < LOOK ? { rows: [KILL] } : {})
    expect(play({ feed: [], seconds: 7, scene })).toEqual([])
  })
})
