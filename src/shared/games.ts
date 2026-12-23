import type { GameEventKind } from './events.ts'

export interface Game {
  name: string
  /** The program that runs while the game is open. */
  process: string
  /** What LitePulse can detect in this game. */
  detects: GameEventKind[]
  /** What the maker of the game wants its players to read. */
  notice: string
}

export const GAMES = {
  valorant: {
    name: 'VALORANT',
    process: 'VALORANT-Win64-Shipping.exe',
    detects: ['kill', 'death', 'assist'],
    notice:
      "LitePulse isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.",
  },
} satisfies Record<string, Game>

export type GameId = keyof typeof GAMES

export const GAME_IDS = Object.keys(GAMES) as GameId[]
