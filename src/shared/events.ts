import { GAMES, type GameId } from './games.ts'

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
  'bookmark',
] as const

export type GameEventKind = (typeof EVENT_KINDS)[number]

export interface GameEvent {
  kind: GameEventKind
  /** Seconds from the start of the video the event belongs to. */
  time: number
  /** When it began, if it took a while. Also in seconds from the start of the video. */
  start?: number
  headshot?: boolean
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
  return TITLES[mainKindOf(events)]
}

/** The events between two points of a video, with times counted from the first point. */
export function eventsBetween(events: GameEvent[], start: number, end: number): GameEvent[] {
  return events
    .filter((event) => event.time >= start && event.time <= end)
    .map((event) => ({
      ...event,
      time: event.time - start,
      ...(event.start !== undefined && { start: Math.max(0, event.start - start) }),
    }))
}
