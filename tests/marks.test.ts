import { expect, it } from 'vitest'
import { marksOf } from '../src/renderer/editor/marks.ts'
import type { GameEvent } from '../src/shared/events.ts'

const kill = (time: number): GameEvent => ({ kind: 'kill', time })
const death = (time: number): GameEvent => ({ kind: 'death', time })
/** Ten pixels for every second. */
const xOf = (time: number) => time * 10

it('gives events with enough room a mark of their own', () => {
  const marks = marksOf([kill(5), death(10)], xOf)
  expect(marks.map((mark) => mark.x)).toEqual([50, 100])
  expect(marks.map((mark) => mark.counts)).toEqual([[['kill', 1]], [['death', 1]]])
})

it('joins events that are close together, and puts the mark at the first one', () => {
  const [mark, ...others] = marksOf([kill(10), kill(11), death(12)], xOf)
  expect(others).toEqual([])
  expect(mark.x).toBe(100)
  expect(mark.counts).toEqual([
    ['kill', 2],
    ['death', 1],
  ])
})

it('never lets two marks overlap', () => {
  const events = Array.from({ length: 60 }, (_, i) => (i % 4 ? kill(i * 1.7) : death(i * 1.7)))
  const marks = marksOf(events, xOf)
  expect(marks.flatMap((mark) => mark.events)).toEqual(events)
  for (const [index, mark] of marks.entries()) {
    expect(mark.x).toBe(xOf(mark.events[0].time))
    // They all begin half an icon before their time.
    const next = marks[index + 1]
    if (next) expect(mark.x + mark.width).toBeLessThan(next.x)
  }
})
