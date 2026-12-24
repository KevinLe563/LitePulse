import type { ClipPlan } from '../../shared/clips.ts'
import { endOf } from '../../shared/events.ts'
import type { Segment } from '../../shared/library.ts'

/** The parts of a video that a new clip is made of, in order and without overlaps. */
export type Parts = Segment[]

/** No part gets shorter than this, in seconds. */
export const MIN_PART = 0.2

/** Lets the part that is at the given time start there, or else the next or the last one. */
export function startPartAt(parts: Parts, time: number, duration: number): Parts {
  const index = parts.findIndex((part) => part.end > time)
  if (index < 0) return replacePart(parts, parts.length - 1, { start: time, end: duration })
  return replacePart(parts, index, { ...parts[index], start: time })
}

/** Lets the part that is at the given time end there, or else the one before or the first one. */
export function endPartAt(parts: Parts, time: number): Parts {
  const index = parts.findLastIndex((part) => part.start < time)
  if (index < 0) return replacePart(parts, 0, { start: 0, end: time })
  return replacePart(parts, index, { ...parts[index], end: time })
}

function replacePart(parts: Parts, index: number, part: Segment): Parts {
  return part.end - part.start >= MIN_PART ? parts.with(index, part) : parts
}

/** Moves the start or end of a part, but not past its neighbours. */
export function moveEdge(
  parts: Parts,
  index: number,
  edge: keyof Segment,
  time: number,
  duration: number,
): Parts {
  const { start, end } = parts[index]
  const [lowest, highest] =
    edge === 'start'
      ? [parts[index - 1]?.end ?? 0, end - MIN_PART]
      : [start + MIN_PART, parts[index + 1]?.start ?? duration]
  const position = Math.min(highest, Math.max(lowest, time))
  return parts.with(index, { ...parts[index], [edge]: position })
}

/** Adds a part, and joins it with the parts that it touches. */
export function addPart(parts: Parts, part: Segment): Parts {
  const joined: Parts = []
  for (const { start, end } of [...parts, part].sort((a, b) => a.start - b.start)) {
    const last = joined.at(-1)
    if (last && start <= last.end) last.end = Math.max(last.end, end)
    else joined.push({ start, end })
  }
  return joined
}

/** The part that shows everything that happens in a moment, or nothing. */
export function partWith(parts: Parts, { events }: ClipPlan): Segment | undefined {
  const [first, last] = [events[0].time, endOf(events[events.length - 1])]
  return parts.find(({ start, end }) => start <= first && last <= end)
}

/** Takes out the part that shows a moment. Other moments that are in it stay. */
export function removeMoment(parts: Parts, moment: ClipPlan, moments: ClipPlan[]): Parts {
  const part = partWith(parts, moment)
  if (!part) return parts
  return moments
    .filter((other) => other !== moment && partWith([part], other))
    .map(({ start, end }) => ({
      start: Math.max(start, part.start),
      end: Math.min(end, part.end),
    }))
    .reduce(
      addPart,
      parts.filter((other) => other !== part),
    )
}

/**
 * Tells how to go on when the video has played from one time to another: it skips what is
 * cut out, and stops after the last part. Outside of the parts it just keeps playing.
 */
export function playOn(parts: Parts, from: number, to: number): 'on' | 'stop' | { jumpTo: number } {
  const index = parts.findIndex(({ start, end }) => from >= start && from < end && to >= end)
  if (index < 0) return 'on'
  const next = parts[index + 1]
  return next ? { jumpTo: next.start } : 'stop'
}

export function lengthOf(parts: Parts): number {
  return parts.reduce((sum, { start, end }) => sum + end - start, 0)
}

export function isWhole(parts: Parts, duration: number): boolean {
  return lengthOf(parts) >= duration
}
