import type { GameEventKind } from './events.ts'

export interface Game {
  name: string
  /** The program that runs while the game is open. */
  process: string
  /** What LitePulse can detect in this game. */
  detects: GameEventKind[]
}

export const GAMES = {
  valorant: {
    name: 'VALORANT',
    process: 'VALORANT-Win64-Shipping.exe',
    detects: ['kill', 'death', 'assist'],
  },
} as const satisfies Record<string, Game>

export type GameId = keyof typeof GAMES

export const GAME_IDS = Object.keys(GAMES) as GameId[]
