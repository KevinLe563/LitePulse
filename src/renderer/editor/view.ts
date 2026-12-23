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

/** Seconds from one tick to the next. The first two are too short to write down. */
const STEPS = [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600]
/** Pixels that a written time needs, and that two lines need to stay apart. */
const LABEL_GAP = 84
const LINE_GAP = 9

export interface Ticks {
  /** Round times to write along the timeline. */
  labels: number[]
  /** Times for the lines in between, which divide the way from label to label evenly. */
  lines: number[]
}

export function ticksOf(view: View, width: number): Ticks {
  const pixels = width / (view.end - view.start)
  const labelStep = STEPS.find((step) => step >= 0.1 && step * pixels >= LABEL_GAP) ?? 3600
  const isEven = (step: number) => (labelStep / step) % 1 < 1e-6
  const step = STEPS.find((step) => step * pixels >= LINE_GAP && isEven(step)) ?? labelStep

  const labels: number[] = []
  const lines: number[] = []
  const last = Math.floor(view.end / labelStep)
  for (let label = Math.floor(view.start / labelStep); label <= last; label++) {
    for (let line = 0; line < Math.round(labelStep / step); line++) {
      const time = label * labelStep + line * step
      if (time < view.start || time > view.end) continue
      if (line === 0) labels.push(time)
      else lines.push(time)
    }
  }
  return { labels, lines }
}
