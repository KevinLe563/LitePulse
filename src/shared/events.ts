import { GAMES, type GameId } from './games.ts'

/** What LitePulse can spot in a game, plus the marks a player sets with the clip hotkey. */
export type GameEventKind = 'kill' | 'death' | 'assist' | 'bookmark'

export interface GameEvent {
  kind: GameEventKind
  /** Seconds from the start of the video the event belongs to. */
  time: number
  headshot?: boolean
}

const KINDS: GameEventKind[] = ['kill', 'death', 'assist', 'bookmark']

/** How many events of each kind there are. Leaves out what never happened. */
export function countEvents(events: GameEvent[]): Array<[GameEventKind, number]> {
  return KINDS.map((kind): [GameEventKind, number] => [
    kind,
    events.filter((event) => event.kind === kind).length,
  ]).filter(([, amount]) => amount > 0)
}

const STREAKS = ['Kill', 'Double kill', 'Triple kill', 'Quad kill']

/** A short title for a clip, such as "Triple kill". */
export function describeEvents(events: GameEvent[], game?: GameId): string {
  const { streaks = STREAKS } = game ? GAMES[game] : {}
  const kills = events.filter((event) => event.kind === 'kill')
  if (kills.length === 1 && kills[0].headshot) return 'Headshot kill'
  if (kills.length > 0) return streaks[kills.length - 1] ?? `${kills.length} kills`
  if (events.some((event) => event.kind === 'death')) return 'Death'
  if (events.some((event) => event.kind === 'assist')) return 'Assist'
  return 'Clip'
}

/** The events between two points of a video, with times counted from the first point. */
export function eventsBetween(events: GameEvent[], start: number, end: number): GameEvent[] {
  return events
    .filter((event) => event.time >= start && event.time <= end)
    .map((event) => ({ ...event, time: event.time - start }))
}
