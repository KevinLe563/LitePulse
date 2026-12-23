import { expect, it } from 'vitest'
import { moveView, ticksOf, viewAround, zoomView } from '../src/renderer/editor/view.ts'

const all = { start: 0, end: 600 }

it('zooms around the pointer, which stays at the same time', () => {
  const view = zoomView(all, 150, 0.5, 600)
  expect(view).toEqual({ start: 75, end: 375 })
  expect((150 - view.start) / 300).toBeCloseTo(150 / 600)
})

it('never shows more than the video, or less than two seconds', () => {
  expect(zoomView(all, 300, 2, 600)).toEqual(all)
  const closest = zoomView(all, 300, 0.0001, 600)
  expect(closest.end - closest.start).toBe(2)
  expect(zoomView({ start: 0, end: 1.5 }, 1, 0.5, 1.5)).toEqual({ start: 0, end: 1.5 })
})

it('stops at both ends of the video', () => {
  const view = { start: 100, end: 200 }
  expect(moveView(view, -50, 600)).toEqual({ start: 0, end: 100 })
  expect(moveView(view, 900, 600)).toEqual({ start: 500, end: 600 })
})

it('shows a moment with some room around it', () => {
  expect(viewAround({ start: 100, end: 120 }, 600)).toEqual({ start: 92, end: 128 })
  expect(viewAround({ start: 0, end: 20 }, 600).start).toBe(0)
  expect(viewAround({ start: 5, end: 10 }, 12)).toEqual({ start: 0, end: 12 })
})

it('writes round times along the timeline, with room to read them', () => {
  expect(ticksOf(all, 1000).labels).toEqual([0, 60, 120, 180, 240, 300, 360, 420, 480, 540, 600])
  expect(ticksOf({ start: 10.5, end: 14.5 }, 1000).labels).toEqual([
    10.5, 11, 11.5, 12, 12.5, 13, 13.5, 14, 14.5,
  ])
})

it('puts lines between the written times', () => {
  expect(ticksOf({ start: 8, end: 40 }, 320)).toEqual({
    labels: [10, 20, 30, 40],
    lines: [8, 9, 11, 12, 13, 14, 15, 16, 17, 18, 19].concat([
      21, 22, 23, 24, 25, 26, 27, 28, 29, 31, 32, 33, 34, 35, 36, 37, 38, 39,
    ]),
  })
})

it.each([2, 5, 33, 90, 600, 1500, 7200])('divides %i seconds evenly', (duration) => {
  for (const width of [600, 1000, 2400]) {
    const { labels, lines } = ticksOf({ start: 0, end: duration }, width)
    const all = [...labels, ...lines].sort((a, b) => a - b)
    const gaps = all.slice(1).map((time, i) => ((time - all[i]) * width) / duration)
    expect(Math.min(...gaps)).toBeGreaterThan(8.9)
    expect(Math.max(...gaps)).toBeCloseTo(Math.min(...gaps))
    expect(labels[1] / all[1]).toBeCloseTo(Math.round(labels[1] / all[1]))
  }
})
