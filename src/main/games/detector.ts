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
   * Returns the events that have become certain since the last look. Gets the part of the
   * picture that the game's `view` asks for, the time of the video that it shows, and the time
   * that it is now. A picture can come in late when the computer is busy.
   */
  look(image: RgbImage, time: number, now: number): GameEvent[]
  /** Returns the events that were still undecided when the recording ended. */
  flush(): GameEvent[]
  /** When something happened whose event takes longer than the usual delay. */
  readonly undecidedSince?: number
}

/**
 * The part of the picture that a detector gets to see. Games scale what they show by the
 * height of the picture, so that is the unit of all numbers.
 */
export interface View {
  /** Where it begins, from the middle of the picture. */
  left: number
  /** Where it ends, from the middle of the picture. Without it, that is the right edge. */
  right?: number
  /** Where it begins, from the top of the picture. */
  top: number
  height: number
}

/**
 * What LitePulse downloads for a game. Every folder in here becomes one file, which isn't
 * part of the app, because not everybody plays every game.
 */
export interface GamePack {
  createDetector: () => EventDetector
  view: View
  looksPerSecond: number
  /**
   * How many seconds it usually takes at most until an event is reported. Clips have to wait for
   * that. What comes later still gets its clip, and is added to the clips that already show it.
   */
  reportDelay: number
  /** Whether its detector only needs pictures, and so can look at a finished video again. */
  isVisual?: boolean
  /**
   * For games that only tell what happens in them after somebody has asked for that in a file.
   * Gets the folder of the game, and returns whether the game has to be restarted if it is open.
   */
  connect?: (folder: string) => Promise<boolean>
  /** Removes that file again. */
  disconnect?: (folder: string) => Promise<void>
}

/** For detectors that don't need the picture. */
export const NO_VIEW: View = { left: 0, top: 0, height: 0.02 }

/** Stands in for a file that is missing. The game is recorded, but nothing is found in it. */
export const EMPTY_PACK: GamePack = {
  createDetector: () => ({ look: () => [], flush: () => [] }),
  view: NO_VIEW,
  looksPerSecond: 1,
  reportDelay: 0,
}
