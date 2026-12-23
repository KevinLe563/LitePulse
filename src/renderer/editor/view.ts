import type { Segment } from '../../shared/library.ts'

/** The part of the video that fills the timeline. */
export type View = Segment

/** The timeline never shows less than this many seconds. */
const MIN_SPAN = 2

/** Shows more or less around a time, which stays where it is on the screen. */
export function zoomView(view: View, time: number, factor: number, duration: number): View {
  const span = view.end - view.start
  const newSpan = Math.min(duration, Math.max(Math.min(MIN_SPAN, duration), span * factor))
  const position = (time - view.start) / span
  return moveView({ start: 0, end: newSpan }, time - position * newSpan, duration)
}

/** Lets the timeline start at another time, without going past either end of the video. */
export function moveView(view: View, start: number, duration: number): View {
  const span = view.end - view.start
  const first = Math.max(0, Math.min(duration - span, start))
  return { start: first, end: first + span }
}

/** Shows a part of the video with some room on both sides. */
export function viewAround({ start, end }: Segment, duration: number): View {
  const room = Math.max(4, (end - start) * 0.4)
  const span = Math.min(duration, end - start + 2 * room)
  return moveView({ start: 0, end: span }, start - room, duration)
}

const STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600]

/** Round times to write along the timeline, at least `minGap` pixels apart. */
export function ticksOf(view: View, width: number, minGap = 84): number[] {
  const secondsPerPixel = (view.end - view.start) / width
  const step = STEPS.find((seconds) => seconds / secondsPerPixel >= minGap) ?? 3600
  const first = Math.ceil(view.start / step)
  const last = Math.floor(view.end / step)
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => (first + i) * step)
}
