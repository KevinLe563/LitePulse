import type { GameEventKind } from './events.ts'
import type { GameId } from './games.ts'

/** What the recorder is doing. */
export type RecorderStatus = { problem?: string } & (
  | { state: 'waiting' }
  /** The player stopped the recording, so the running game is left alone. */
  | { state: 'stopped'; game: GameId }
  | { state: 'starting'; game: GameId }
  | {
      state: 'recording'
      game: GameId
      /** Milliseconds since 1970. */
      since: number
      /** What has happened so far. Leaves out what never did. */
      events: Partial<Record<GameEventKind, number>>
      clips: number
    }
  /** The player is away. The recording goes on once they are back. */
  | { state: 'paused'; game: GameId }
  /** The game is over and the last clips are being made. */
  | { state: 'saving' }
)

/** What LitePulse listens to while it records. */
export type SoundInput = 'computer' | 'microphone'

/** Why something can't be heard. */
export interface SoundProblem {
  message: string
  /** Windows doesn't let LitePulse listen, which the player can change. */
  isBlocked: boolean
}

/** The file that LitePulse needs to find something in a game. */
export interface GameDownload {
  /** Bytes. */
  size: number
  /** How much of it has arrived, in percent, while it is on its way. */
  percent?: number
}

/** Whether there is a newer version of LitePulse. */
export type UpdateStatus =
  | { state: 'none' }
  | { state: 'checking' }
  | { state: 'downloading'; version: string; percent: number }
  /** The new version only has to be installed. */
  | { state: 'ready'; version: string }
