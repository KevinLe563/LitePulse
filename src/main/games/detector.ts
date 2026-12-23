import type { GameEvent } from '../../shared/events.ts'

/** Packed RGB pixels, three bytes each, scaled so that the game image is 1080 px tall. */
export interface RgbImage {
  width: number
  height: number
  data: Uint8Array
}

/** Finds events in a game while it is being recorded. */
export interface EventDetector {
  /**
   * Returns the events that have become certain since the last look. Gets the upper right
   * part of the picture, and the time of the video that it shows.
   */
  look(image: RgbImage, time: number): GameEvent[]
  /** Returns the events that were still undecided when the recording ended. */
  flush(): GameEvent[]
}

/**
 * What LitePulse downloads for a game. Every folder in here becomes one file, which isn't
 * part of the app, because not everybody plays every game.
 */
export interface GamePack {
  createDetector: () => EventDetector
  looksPerSecond: number
  /** The longest time, in seconds, between an event and its report. */
  reportDelay: number
}

/** Stands in for a file that is missing. The game is recorded, but nothing is found in it. */
export const EMPTY_PACK: GamePack = {
  createDetector: () => ({ look: () => [], flush: () => [] }),
  looksPerSecond: 1,
  reportDelay: 0,
}
