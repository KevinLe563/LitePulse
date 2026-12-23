import type { GameEvent } from '../../../shared/events.ts'
import type { EventDetector, RgbImage } from '../detector.ts'
import { findOwnRows, type OwnRow } from './killFeed.ts'

/** How long a row stays in the feed, in seconds. */
const ROW_LIFETIME = 5.2
/** Fewer sightings than this is a flash of colour, not a row. */
const MIN_SIGHTINGS = 3

/** Events are reported when their row leaves the feed, which is at most this many seconds later. */
export const REPORT_DELAY = ROW_LIFETIME + 0.8

interface Track {
  row: OwnRow
  firstSeen: number
  sightings: number
  headshots: number
}

/**
 * Turns feed rows into events, one per kill or death.
 *
 * The same row shows up in many frames, so each sighting is matched to the rows
 * already known. That leans on how the feed behaves: rows only ever move up,
 * leave oldest first, and all stay for the same time.
 */
export class KillFeedTracker implements EventDetector {
  private tracks: Track[] = []

  /** Returns the events whose rows have just left the feed. */
  look(image: RgbImage, time: number): GameEvent[] {
    const events = this.close((track) => time - track.firstSeen > ROW_LIFETIME)

    let next = 0
    for (const row of findOwnRows(image)) {
      let match = next
      while (match < this.tracks.length && !canBeSameRow(this.tracks[match].row, row)) match++

      if (match === this.tracks.length) {
        this.tracks.push({ row, firstSeen: time, sightings: 1, headshots: Number(row.headshot) })
      } else {
        const track = this.tracks[match]
        track.row = row
        track.sightings++
        track.headshots += Number(row.headshot)
      }
      next = match + 1
    }
    return events
  }

  /** Call when the recording ends, to get events whose rows were still showing. */
  flush(): GameEvent[] {
    return this.close(() => true)
  }

  private close(isGone: (track: Track) => boolean): GameEvent[] {
    const gone = this.tracks.filter(isGone)
    this.tracks = this.tracks.filter((track) => !gone.includes(track))
    return gone.filter((track) => track.sightings >= MIN_SIGHTINGS).map(toEvent)
  }
}

function toEvent({ row, firstSeen, sightings, headshots }: Track): GameEvent {
  if (row.kind !== 'kill') return { kind: row.kind, time: firstSeen }
  return { kind: 'kill', time: firstSeen, headshot: headshots >= Math.max(2, sightings * 0.2) }
}

function canBeSameRow(known: OwnRow, seen: OwnRow): boolean {
  if (known.kind !== seen.kind || seen.y > known.y + 6) return false
  // The arrow's place depends on the victim's name, and it is the steadiest part of a row.
  if (Math.abs(known.arrow - seen.arrow) > 4) return false
  // Scenery can pass for an assist badge, but it does not hold still.
  return known.kind !== 'assist' || Math.abs(known.x - seen.x) <= 3
}
