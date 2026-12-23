import type { GameEvent } from '../../shared/events.ts'
import type { GameId } from '../../shared/games.ts'
import type { RgbImage } from './valorant/killFeed.ts'
import { KillFeedTracker, REPORT_DELAY } from './valorant/tracker.ts'

/** Finds events in a game by looking at the recorded picture. */
export interface EventDetector {
  /** Takes the next image and returns the events that are now certain. */
  push(image: RgbImage, time: number): GameEvent[]
  /** Returns the events that were still undecided when the recording ended. */
  flush(): GameEvent[]
}

interface DetectorInfo {
  create: () => EventDetector
  /** The longest time, in seconds, between an event and its report. */
  reportDelay: number
}

export const DETECTORS: Record<GameId, DetectorInfo> = {
  valorant: { create: () => new KillFeedTracker(), reportDelay: REPORT_DELAY },
}
