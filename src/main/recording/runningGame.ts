import type { GameId } from '../../shared/games.ts'
import type { Size } from '../ffmpeg/capture.ts'

export interface RunningGame {
  game: GameId
  processId: number
  /** Left out while the game has no window, or only a small one such as a splash screen. */
  window?: GameWindow
}

export interface GameWindow {
  handle: number
  isMinimized: boolean
  /** Whether the player is in the game, and not in another window. */
  isActive: boolean
  /** The size of the picture, without the window's borders. */
  size: Size
  /** The screen that the window is on, with its number in the order that FFmpeg uses. */
  screen: Size & { x: number; y: number; output: number }
}

/** Looks for supported games that are open right now. */
export type FindGames = () => RunningGame[]
