import { describe, expect, it } from 'vitest'
import { movePart, placeFor, placeSong, shotAt, shotsOf } from '../src/renderer/montage/shots.ts'

/** Parts of 4, 2 and 6 seconds. */
const parts = [
  { videoId: 'a', start: 1, end: 5 },
  { videoId: 'b', start: 0, end: 2 },
  { videoId: 'c', start: 3, end: 9 },
]
const shots = shotsOf(parts)

describe('the clips of a montage', () => {
  it('follow each other', () => {
    expect(shots.map(({ at }) => at)).toEqual([0, 4, 6])
    expect([0, 3.9, 4, 5.9, 6, 11.9].map((time) => shotAt(shots, time))).toEqual([0, 0, 1, 1, 2, 2])
    // The last picture stays after the end.
    expect(shotAt(shots, 12)).toBe(2)
  })

  it('change places once one of them covers half of its neighbour', () => {
    expect(placeFor(shots, 0, 0)).toBe(0)
    expect(placeFor(shots, 0, 0.9)).toBe(0)
    expect(placeFor(shots, 0, 1.1)).toBe(1)
    expect(placeFor(shots, 0, 5.1)).toBe(2)
    expect(placeFor(shots, 0, 20)).toBe(2)
    expect(placeFor(shots, 2, 5.1)).toBe(2)
    expect(placeFor(shots, 2, 4.9)).toBe(1)
    expect(placeFor(shots, 2, -3)).toBe(0)

    const order = (from: number, to: number) =>
      movePart(parts, from, to).map(({ videoId }) => videoId)
    expect(order(0, 2)).toEqual(['b', 'c', 'a'])
    expect(order(2, 0)).toEqual(['c', 'a', 'b'])
    expect(order(1, 1)).toEqual(['a', 'b', 'c'])
  })
})

describe('the song of a montage', () => {
  it('can always be heard for at least a second', () => {
    expect(placeSong(3, 200, 12)).toBe(3)
    expect(placeSong(-150, 200, 12)).toBe(-150)
    expect(placeSong(-300, 200, 12)).toBe(-199)
    expect(placeSong(30, 200, 12)).toBe(11)
    // There may not even be a second of montage yet.
    expect(placeSong(5, 200, 0.4)).toBe(0)
  })
})
