import { describe, expect, it } from 'vitest'
import { KillFeedTracker } from '../src/main/games/valorant/tracker.ts'
import type { GameEvent } from '../src/shared/events.ts'
import { drawFeed, type FeedRow } from './support/feed.ts'

const FRAMES_PER_SECOND = 5
const ROW_LIFETIME = 5

/** Plays a match in which each row enters the feed at its time and leaves five seconds later. */
function play(feed: Array<FeedRow & { at: number }>, seconds: number): GameEvent[] {
  const tracker = new KillFeedTracker()
  const events: GameEvent[] = []
  for (let frame = 0; frame < seconds * FRAMES_PER_SECOND; frame++) {
    const time = frame / FRAMES_PER_SECOND
    const rows = feed.filter((row) => time >= row.at && time < row.at + ROW_LIFETIME)
    const justLeft = feed.some((row) => time - row.at >= 5 && time - row.at < 5.2)
    // Rows below a row that has just left slide up into its place.
    events.push(...tracker.push(drawFeed({ rows, slide: justLeft ? -20 : 0 }), time))
  }
  return [...events, ...tracker.flush()]
}

describe('KillFeedTracker', () => {
  it('reports each row once, at the time it first showed', () => {
    const events = play(
      [
        { at: 2, killer: 'me', victim: 'enemy', headshot: true },
        { at: 4, killer: 'teammate', victim: 'enemy' },
        { at: 5, killer: 'me', victim: 'enemy', names: [90, 130] },
        { at: 9, killer: 'enemy', victim: 'me' },
      ],
      18,
    )
    expect(events).toEqual([
      { kind: 'kill', time: 2, headshot: true },
      { kind: 'kill', time: 5, headshot: false },
      { kind: 'death', time: 9 },
    ])
  })

  it('counts two kills of the same enemy as two', () => {
    const kill = { killer: 'me', victim: 'enemy' } as const
    const together = play(
      [
        { at: 1, ...kill },
        { at: 2, ...kill },
      ],
      10,
    )
    expect(together.map((event) => event.time)).toEqual([1, 2])
    const apart = play(
      [
        { at: 1, ...kill },
        { at: 8, ...kill },
      ],
      16,
    )
    expect(apart.map((event) => event.time)).toEqual([1, 8])
  })

  it('ignores something that only flashes by', () => {
    const tracker = new KillFeedTracker()
    tracker.push(drawFeed({ rows: [{ killer: 'me', victim: 'enemy' }] }), 0)
    for (let time = 0.2; time < 7; time += 0.2) {
      expect(tracker.push(drawFeed({ rows: [] }), time)).toEqual([])
    }
    expect(tracker.flush()).toEqual([])
  })

  it('reports rows that are still showing when the recording ends', () => {
    const events = play([{ at: 1, killer: 'me', victim: 'enemy' }], 3)
    expect(events).toEqual([{ kind: 'kill', time: 1, headshot: false }])
  })
})
