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
  expect(ticksOf(all, 1000)).toEqual([0, 60, 120, 180, 240, 300, 360, 420, 480, 540, 600])
  expect(ticksOf({ start: 10.5, end: 14.5 }, 1000)).toEqual([
    10.5, 11, 11.5, 12, 12.5, 13, 13.5, 14, 14.5,
  ])
})
