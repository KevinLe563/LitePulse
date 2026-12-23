import type { Segment } from '../../shared/library.ts'

/** The parts of a video that a new clip is made of, in order and without overlaps. */
export type Parts = Segment[]

/** No part gets shorter than this, in seconds. */
export const MIN_PART = 0.2

/** Lets a part start at the given time: the one that is there, or else the next one. */
export function startPartAt(parts: Parts, time: number): Parts {
  const index = parts.findIndex((part) => part.end > time)
  return replacePart(parts, index, { start: time })
}

/** Lets a part end at the given time: the one that is there, or else the one before. */
export function endPartAt(parts: Parts, time: number): Parts {
  const index = parts.findLastIndex((part) => part.start < time)
  return replacePart(parts, index, { end: time })
}

function replacePart(parts: Parts, index: number, change: Partial<Segment>): Parts {
  if (index < 0) return parts
  const part = { ...parts[index], ...change }
  return part.end - part.start >= MIN_PART ? parts.with(index, part) : parts
}

/** The position of the part at the given time, or -1 when that time is cut out. */
export function partAt(parts: Parts, time: number): number {
  return parts.findIndex((part) => time >= part.start && time < part.end)
}

export function splitAt(parts: Parts, time: number): Parts {
  const index = partAt(parts, time)
  if (index < 0) return parts
  const { start, end } = parts[index]
  if (time - start < MIN_PART || end - time < MIN_PART) return parts
  return parts.toSpliced(index, 1, { start, end: time }, { start: time, end })
}

/** At least one part always stays. */
export function removePart(parts: Parts, index: number): Parts {
  return parts.length > 1 && index >= 0 ? parts.toSpliced(index, 1) : parts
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
  for (const next of [...parts, part].sort((a, b) => a.start - b.start)) {
    const last = joined.at(-1)
    if (last && next.start <= last.end) last.end = Math.max(last.end, next.end)
    else joined.push({ ...next })
  }
  return joined
}

export function lengthOf(parts: Parts): number {
  return parts.reduce((sum, { start, end }) => sum + end - start, 0)
}

export function isWhole(parts: Parts, duration: number): boolean {
  return lengthOf(parts) >= duration
}
