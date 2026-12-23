import { describe, expect, it } from 'vitest'
import {
  addPart,
  endPartAt,
  isWhole,
  lengthOf,
  moveEdge,
  partAt,
  removePart,
  splitAt,
  startPartAt,
} from '../src/renderer/editor/parts.ts'

const whole = [{ start: 0, end: 60 }]
const two = [
  { start: 10, end: 20 },
  { start: 30, end: 40 },
]

describe('choosing where a part starts and ends', () => {
  it('trims the whole video from both sides', () => {
    expect(endPartAt(startPartAt(whole, 12), 30)).toEqual([{ start: 12, end: 30 }])
  })

  it('changes the part at the playhead', () => {
    expect(startPartAt(two, 35)).toEqual([two[0], { start: 35, end: 40 }])
    expect(endPartAt(two, 15)).toEqual([{ start: 10, end: 15 }, two[1]])
  })

  it('stretches the nearest part when the playhead is in a gap', () => {
    expect(startPartAt(two, 25)).toEqual([two[0], { start: 25, end: 40 }])
    expect(endPartAt(two, 25)).toEqual([{ start: 10, end: 25 }, two[1]])
  })

  it('changes nothing when there is no part to change', () => {
    expect(startPartAt(two, 50)).toBe(two)
    expect(endPartAt(two, 5)).toBe(two)
    expect(endPartAt(two, 10.05)).toBe(two)
  })
})

describe('splitting and removing', () => {
  it('splits a part so that one half can be removed', () => {
    const split = splitAt(whole, 25)
    expect(split).toEqual([
      { start: 0, end: 25 },
      { start: 25, end: 60 },
    ])
    expect(removePart(split, partAt(split, 40))).toEqual([{ start: 0, end: 25 }])
  })

  it('does not split in a gap or right next to an edge', () => {
    expect(splitAt(two, 25)).toBe(two)
    expect(splitAt(two, 10.1)).toBe(two)
  })

  it('never removes the last part', () => {
    expect(removePart(whole, 0)).toBe(whole)
    expect(removePart(two, -1)).toBe(two)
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

it('adds up the length of all parts', () => {
  expect(lengthOf(two)).toBe(20)
  expect(isWhole(two, 60)).toBe(false)
  expect(isWhole(whole, 60)).toBe(true)
  expect(isWhole(splitAt(whole, 25), 60)).toBe(true)
})
