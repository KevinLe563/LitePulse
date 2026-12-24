import type { MontagePart } from '../../shared/montage.ts'

/** A part of a montage, together with its place in it. */
export interface Shot extends MontagePart {
  /** When it begins, in seconds of the montage. */
  at: number
}

export function shotsOf(parts: MontagePart[]): Shot[] {
  let at = 0
  return parts.map((part) => {
    const shot = { ...part, at }
    at += part.end - part.start
    return shot
  })
}

/** Which one is showing at some time. After the end of the montage, that is still the last one. */
export function shotAt(shots: Shot[], time: number): number {
  return Math.max(
    0,
    shots.findLastIndex(({ at }) => at <= time),
  )
}

/** Which place a part gets when its left side is dragged to some time. */
export function placeFor(shots: Shot[], index: number, left: number): number {
  const right = left + shots[index].end - shots[index].start
  const middleOf = ({ at, start, end }: Shot) => at + (end - start) / 2
  const passed = shots.filter((shot, i) => i > index && right > middleOf(shot)).length
  const returned = shots.filter((shot, i) => i < index && left < middleOf(shot)).length
  return index + passed - returned
}

export function movePart(parts: MontagePart[], from: number, to: number): MontagePart[] {
  return parts.toSpliced(from, 1).toSpliced(to, 0, parts[from])
}

/** At least this much of a song stays in the montage, in seconds. */
const MIN_SONG = 1

/** Where a song can begin, as close as possible to `start`. */
export function placeSong(start: number, songLength: number, montageLength: number): number {
  return Math.min(Math.max(start, MIN_SONG - songLength), Math.max(0, montageLength - MIN_SONG))
}
