import type { GameEvent } from '../../../shared/events.ts'
import type { OwnPart, Row } from './killFeed.ts'

/** How long a row stays in the feed, in seconds. */
const ROW_LIFETIME = 5
/** Fewer sightings than this is a flash of colour, not a row. */
const MIN_SIGHTINGS = 3
/**
 * The row below takes the place of a row that has left, but not before this many seconds. So
 * whatever is seen there sooner is still the same row.
 */
const MAX_GAP = 0.44

/** Events are reported when it is time for their row to leave, so at most this many seconds later. */
export const REPORT_DELAY = ROW_LIFETIME + 1

/** A row that is being followed. */
interface Track {
  /** What it was like when it was last seen. */
  row: Row
  /** When it came in. */
  start: number
  lastSeen: number
  sightings: number
  /** What the player did in it, for every time that this could be seen. */
  own: OwnPart[]
  isReported?: boolean
}

/**
 * Turns feed rows into events, one per kill or death.
 *
 * The same row shows up in many frames, so each sighting is matched to the rows already known.
 * All rows are followed, because it can take a moment until one of the player's is recognized as
 * such. The screen turns red when they die, for example.
 */
export class KillFeedTracker {
  /** In the order in which the rows have come in, which is also their order on the screen. */
  private tracks: Track[] = []
  private lastLook = Number.NEGATIVE_INFINITY

  /** Takes the rows that show at some time. Returns the events that are certain by now. */
  add(rows: Row[], time: number): GameEvent[] {
    const events = this.report(({ start }) => time - start > ROW_LIFETIME)
    // When the match ends, rows stay longer than usual. They still have to be followed then.
    this.tracks = this.tracks.filter(({ lastSeen, own, isReported }) => {
      return time - lastSeen <= MAX_GAP || (own.length > 0 && !isReported)
    })

    const known = findAgain(rows, this.tracks, time)
    // Without a look shortly before, there's no telling how long the row has been there.
    const start = time - this.lastLook < 1 ? (this.lastLook + time) / 2 : time
    // A new row comes in below the known ones, even those that can't be seen right now.
    let place = this.tracks.length
    for (const row of rows.toReversed()) {
      const own = row.own ? [row.own] : []
      const track = known.get(row)
      if (track) {
        Object.assign(track, { row, lastSeen: time, sightings: track.sightings + 1 })
        track.own.push(...own)
        place = this.tracks.indexOf(track)
      } else {
        this.tracks.splice(place, 0, { row, start, lastSeen: time, sightings: 1, own })
      }
    }
    this.lastLook = time
    return events
  }

  /** Call when the recording ends, to get events whose rows were still showing. */
  flush(): GameEvent[] {
    return this.report(() => true)
  }

  private report(isDue: (track: Track) => boolean): GameEvent[] {
    const due = this.tracks.filter((track) => !track.isReported && isDue(track))
    for (const track of due) track.isReported = true
    return due.flatMap(toEvents)
  }
}

function toEvents({ start, own }: Track): GameEvent[] {
  // Scenery can pass for an assist badge, but it does not hold still.
  const isSame = (a: OwnPart, b: OwnPart) =>
    a.kind === b.kind && (a.kind !== 'assist' || Math.abs(a.x - b.x) <= 3)
  const sightings = own
    .map((part) => own.filter((other) => isSame(part, other)))
    .reduce((most, some) => (some.length > most.length ? some : most), [])
  if (sightings.length < MIN_SIGHTINGS) return []

  const [{ kind }] = sightings
  if (kind !== 'kill') return [{ kind, time: start }]
  const headshots = sightings.filter((part) => part.headshot).length
  const headshot = headshots >= Math.max(2, sightings.length * 0.2)
  return [{ kind, time: start, headshot }]
}

/** A row that is known already, and the ones above it. */
interface Match {
  row: number
  track: number
  score: number
  above?: Match
}

/**
 * Finds the known rows in a new picture. Rows only ever move up, so they keep their order. If
 * there are several ways to match them, the one that explains the most is right.
 */
function findAgain(rows: Row[], tracks: Track[], time: number): Map<Row, Track> {
  const matches: Match[] = []
  for (const row of rows.keys()) {
    for (const track of tracks.keys()) {
      if (!canBeSame(tracks[track], rows[row])) continue
      const above = findBest(matches.filter((other) => other.row < row && other.track < track))
      const score = (above?.score ?? 0) + likenessOf(tracks[track], rows[row], time)
      matches.push({ row, track, score, above })
    }
  }

  const found = new Map<Row, Track>()
  for (let match = findBest(matches); match; match = match.above) {
    found.set(rows[match.row], tracks[match.track])
  }
  return found
}

function findBest(matches: Match[]): Match | undefined {
  return matches.reduce<Match | undefined>(
    (best, match) => (best && best.score >= match.score ? best : match),
    undefined,
  )
}

/** Tells how well a row fits to a known one, for when it could be another one too. */
function likenessOf({ start, sightings, own }: Track, seen: Row, time: number): number {
  // It should have left by now.
  if (time - start > ROW_LIFETIME + 0.1) return 1
  const isSameKind = own.length > 0 === (seen.own !== undefined)
  // Something in the scenery can look like a row, but not for long.
  return 10 + Math.min(sightings, 3) + (isSameKind ? 3 : 0)
}

function canBeSame({ row }: Track, seen: Row): boolean {
  // The arrow's place depends on the victim's name, and it is the steadiest part of a row.
  return (
    row.isByTeam === seen.isByTeam && seen.y <= row.y + 6 && Math.abs(row.arrow - seen.arrow) <= 4
  )
}
