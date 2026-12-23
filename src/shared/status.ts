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
      kills: number
      deaths: number
      clips: number
    }
  /** The game is over and the last clips are being made. */
  | { state: 'saving' }
)

/** Whether there is a newer version of LitePulse. */
export type UpdateStatus =
  | { state: 'none' }
  | { state: 'checking' }
  | { state: 'downloading'; version: string; percent: number }
  /** The new version only has to be installed. */
  | { state: 'ready'; version: string }
