import { describe, expect, it } from 'vitest'
import {
  addPart,
  endPartAt,
  isWhole,
  lengthOf,
  moveEdge,
  partWith,
  playOn,
  removeMoment,
  startPartAt,
} from '../src/renderer/editor/parts.ts'
import type { ClipPlan } from '../src/shared/clips.ts'

const whole = [{ start: 0, end: 60 }]
const two = [
  { start: 10, end: 20 },
  { start: 30, end: 40 },
]

describe('choosing where a part starts and ends', () => {
  it('trims the whole video from both sides', () => {
    expect(endPartAt(startPartAt(whole, 12, 60), 30)).toEqual([{ start: 12, end: 30 }])
  })

  it('changes the part at the playhead', () => {
    expect(startPartAt(two, 35, 60)).toEqual([two[0], { start: 35, end: 40 }])
    expect(endPartAt(two, 15)).toEqual([{ start: 10, end: 15 }, two[1]])
  })

  it('stretches the nearest part when the playhead is in a gap', () => {
    expect(startPartAt(two, 25, 60)).toEqual([two[0], { start: 25, end: 40 }])
    expect(endPartAt(two, 25)).toEqual([{ start: 10, end: 25 }, two[1]])
  })

  it('starts over when the playhead is on the other side of the part', () => {
    expect(startPartAt([two[0]], 50, 60)).toEqual([{ start: 50, end: 60 }])
    expect(endPartAt([two[1]], 5)).toEqual([{ start: 0, end: 5 }])
  })

  it('makes no part that is too short', () => {
    expect(endPartAt(two, 10.05)).toBe(two)
    expect(startPartAt(two, 60, 60)).toBe(two)
  })
})

describe('dragging an edge', () => {
  it('stops at the neighbours and at the ends of the video', () => {
    expect(moveEdge(two, 1, 'start', 5, 60)[1].start).toBe(20)
    expect(moveEdge(two, 0, 'end', 50, 60)[0].end).toBe(30)
    expect(moveEdge(two, 0, 'start', -5, 60)[0].start).toBe(0)
    expect(moveEdge(two, 1, 'end', 99, 60)[1].end).toBe(60)
  })

  it('never turns a part inside out', () => {
    expect(moveEdge(two, 0, 'start', 25, 60)[0].start).toBeCloseTo(19.8)
    expect(moveEdge(two, 0, 'end', 2, 60)[0].end).toBeCloseTo(10.2)
  })
})

describe('adding a moment', () => {
  it('puts it in order', () => {
    expect(addPart(two, { start: 22, end: 25 }).map((part) => part.start)).toEqual([10, 22, 30])
  })

  it('joins it with the parts that it touches', () => {
    expect(addPart(two, { start: 18, end: 32 })).toEqual([{ start: 10, end: 40 }])
    expect(two[0].end).toBe(20)
  })
})

describe('taking a moment out', () => {
  const moment = (start: number, end: number, ...times: number[]): ClipPlan => ({
    start,
    end,
    events: times.map((time) => ({ kind: 'kill', time })),
  })
  const first = moment(10, 20, 15)
  const second = moment(18, 32, 25, 28)
  const third = moment(40, 50, 45)
  const moments = [first, second, third]

  it('knows which part shows a moment', () => {
    expect(partWith(two, first)).toBe(two[0])
    expect(partWith(two, second)).toBeUndefined()
    expect(partWith(whole, second)).toBe(whole[0])
  })

  it('is only about moments that are there from start to end', () => {
    const run = { ...moment(12, 80, 15), events: [{ kind: 'task', time: 15, end: 75 } as const] }
    expect(partWith([{ start: 10, end: 80 }], run)).toBeDefined()
    expect(partWith([{ start: 10, end: 20 }], run)).toBeUndefined()
  })

  it('leaves the other parts the way they are', () => {
    const parts = addPart(addPart([], first), { start: 38, end: 47 })
    expect(removeMoment(parts, first, moments)).toEqual([{ start: 38, end: 47 }])
    expect(removeMoment([{ start: 38, end: 47 }], third, moments)).toEqual([])
    expect(removeMoment(parts, second, moments)).toBe(parts)
  })

  it('keeps other moments that are in the same part', () => {
    const joined = addPart(addPart([], first), second)
    expect(joined).toEqual([{ start: 10, end: 32 }])
    expect(removeMoment(joined, first, moments)).toEqual([{ start: 18, end: 32 }])
    expect(removeMoment([{ start: 14, end: 32 }], second, moments)).toEqual([
      { start: 14, end: 20 },
    ])
  })
})

describe('playing the parts', () => {
  it('skips what is cut out, and stops at the end', () => {
    expect(playOn(two, 19.99, 20.01)).toEqual({ jumpTo: 30 })
    expect(playOn(two, 39.99, 40)).toBe('stop')
    // The window was hidden for a while.
    expect(playOn(two, 12, 55)).toEqual({ jumpTo: 30 })
  })

  it('plays on inside and outside of the parts', () => {
    expect(playOn(two, 12, 12.02)).toBe('on')
    expect(playOn(two, 5, 5.02)).toBe('on')
    expect(playOn(two, 9.99, 10.01)).toBe('on')
    expect(playOn(two, 20, 20.02)).toBe('on')
    expect(playOn(two, 45, 45.02)).toBe('on')
  })
})

it('adds up the length of all parts', () => {
  expect(lengthOf(two)).toBe(20)
  expect(isWhole(two, 60)).toBe(false)
  expect(isWhole(whole, 60)).toBe(true)
})
