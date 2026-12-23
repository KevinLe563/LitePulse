import { countEvents, type GameEvent, type GameEventKind } from '../../shared/events.ts'

/** An icon on the timeline for one event, or for several that are too close together. */
export interface Mark {
  /** Pixels from the left to the middle of the mark. */
  x: number
  width: number
  events: GameEvent[]
  counts: Array<[GameEventKind, number]>
}

/** The width of an icon, and what a number next to it adds. */
const ICON = 24
const DIGIT = 8
/** Marks that come closer than this are joined. */
const GAP = 3

/** Turns events, in the order they happened, into marks that never overlap. */
export function marksOf(events: GameEvent[], xOf: (time: number) => number): Mark[] {
  const marks: Mark[] = []
  for (const event of events) {
    let mark = join([event], xOf)
    for (;;) {
      const last = marks.at(-1)
      if (!last || last.x + last.width / 2 + GAP <= mark.x - mark.width / 2) break
      marks.pop()
      mark = join([...last.events, ...mark.events], xOf)
    }
    marks.push(mark)
  }
  return marks
}

function join(events: GameEvent[], xOf: (time: number) => number): Mark {
  const counts = countEvents(events)
  const width = counts.reduce((sum, [, amount]) => sum + widthOf(amount), 0)
  const x = (xOf(events[0].time) + xOf(events[events.length - 1].time)) / 2
  return { x, width, events, counts }
}

function widthOf(amount: number): number {
  return ICON + (amount > 1 ? DIGIT * `${amount}`.length : 0)
}
