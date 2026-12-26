import { GAMES, type GameId } from './games.ts'
import type { Segment } from './library.ts'

/**
 * What LitePulse can spot in a game, plus the marks a player sets with the clip hotkey. What
 * stands out the most comes first.
 */
export const EVENT_KINDS = [
  'kill',
  'death',
  'assist',
  // The player has won the match, or is out of it.
  'victory',
  'knockout',
  // The same for a round.
  'win',
  'loss',
  // One run of a task in an aim trainer.
  'task',
  'bookmark',
] as const

export type GameEventKind = (typeof EVENT_KINDS)[number]

export interface GameEvent {
  kind: GameEventKind
  /** Seconds from the start of the video the event belongs to. */
  time: number
  /** When it began, if it took a while. Also in seconds from the start of the video. */
  start?: number
  /** When it was over, if it went on for a while. */
  end?: number
  /** What the game calls it, such as the name of a task. */
  name?: string
  headshot?: boolean
}

/** When an event was over, which is right away for most of them. */
export function endOf({ time, end = time }: GameEvent): number {
  return end
}

/** How many events of each kind there are. Leaves out what never happened. */
export function countEvents(events: GameEvent[]): Array<[GameEventKind, number]> {
  return EVENT_KINDS.map((kind): [GameEventKind, number] => [
    kind,
    events.filter((event) => event.kind === kind).length,
  ]).filter(([, amount]) => amount > 0)
}

const STREAKS = ['Kill', 'Double kill', 'Triple kill', 'Quad kill']

const TITLES: Record<GameEventKind, string> = {
  kill: 'Kill',
  death: 'Death',
  assist: 'Assist',
  victory: 'Victory',
  knockout: 'Knocked out',
  win: 'Round won',
  loss: 'Round lost',
  task: 'Task',
  bookmark: 'Clip',
}

/** What a clip is mostly about. */
export function mainKindOf(events: GameEvent[]): GameEventKind {
  return EVENT_KINDS.find((kind) => events.some((event) => event.kind === kind)) ?? 'bookmark'
}

/** A short title for a clip, such as "Triple kill". */
export function describeEvents(events: GameEvent[], game?: GameId): string {
  const { streaks = STREAKS } = game ? GAMES[game] : {}
  const kills = events.filter((event) => event.kind === 'kill')
  if (kills.length === 1 && kills[0].headshot) return 'Headshot kill'
  if (kills.length > 0) return streaks[kills.length - 1] ?? `${kills.length} kills`
  const kind = mainKindOf(events)
  const lengthOf = (event: GameEvent) => endOf(event) - event.time
  const [longest] = events
    .filter((event) => event.kind === kind)
    .sort((a, b) => lengthOf(b) - lengthOf(a))
  return longest?.name ?? TITLES[kind]
}

/**
 * What can be seen between two points of a video, apart from glimpses of something much
 * longer. The first point becomes the start of a new video, or `offset` seconds in one.
 */
export function eventsBetween(
  events: GameEvent[],
  from: number,
  to: number,
  offset = 0,
): GameEvent[] {
  const move = (time: number) => Math.min(Math.max(time, from), to) - from + offset
  const isSeen = (event: GameEvent) => {
    const visible = Math.min(endOf(event), to) - Math.max(event.time, from)
    return visible >= Math.min(endOf(event) - event.time, to - from) / 2
  }
  return events.filter(isSeen).map((event) => ({
    ...event,
    time: move(event.time),
    ...(event.start !== undefined && { start: move(event.start) }),
    ...(event.end !== undefined && { end: move(event.end) }),
  }))
}

/** The events that can be seen once parts of a video have been put behind each other. */
export function eventsInParts(events: GameEvent[], parts: Segment[]): GameEvent[] {
  let offset = 0
  return parts.flatMap(({ start, end }) => {
    const visible = eventsBetween(events, start, end, offset)
    offset += end - start
    return visible
  })
}
