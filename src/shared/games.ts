import type { GameEventKind } from './events.ts'

/** The games that LitePulse supports. The player downloads what is needed for each of them. */
export const GAME_IDS = ['valorant', 'cs2', 'tarkov', 'league', 'tft', 'aimlabs'] as const

export type GameId = (typeof GAME_IDS)[number]

export interface Game {
  name: string
  /** What players also call it, or what it used to be called. */
  nickname?: string
  /** The program that runs while the game is open. */
  process: string
  /** The program in its folder that starts it, and has its icon. */
  starter: string
  /** What Riot calls the game in its own files. */
  riotId?: string
  /** The number of the game on Steam, if it is there. */
  steamId?: number
  /** Whether LitePulse hasn't been tried much with this game. */
  isBeta: boolean
  /** What LitePulse can find in this game. */
  detects: GameEventKind[]
  /** The same in words. */
  finds: string
  /** What the player has to do for that. */
  hint?: string
  /** What it counts while recording, by the name of the number. */
  counts: Record<string, GameEventKind[]>
  hasHeadshots: boolean
  /** What one kill, two kills and so on are called, if the game has its own names for that. */
  streaks?: string[]
  /** Where the overlay goes. Riot doesn't want the maps in its games to be covered. */
  overlayCorner: 'top left' | 'bottom right'
  /** What the maker of the game wants its players to read. */
  notice: string
}

const RIOT_NOTICE =
  "LitePulse isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc."

export const GAMES: Record<GameId, Game> = {
  valorant: {
    name: 'VALORANT',
    process: 'VALORANT-Win64-Shipping.exe',
    starter: 'VALORANT.exe',
    riotId: 'valorant.live',
    isBeta: false,
    detects: ['kill', 'death', 'assist'],
    finds: 'kills, deaths and assists',
    counts: { Kills: ['kill'], Deaths: ['death'] },
    hasHeadshots: true,
    overlayCorner: 'bottom right',
    notice: RIOT_NOTICE,
  },
  cs2: {
    name: 'Counter-Strike 2',
    nickname: 'CS2',
    process: 'cs2.exe',
    starter: 'game/bin/win64/cs2.exe',
    steamId: 730,
    isBeta: true,
    detects: ['kill', 'death', 'assist'],
    finds: 'kills, deaths and assists',
    counts: { Kills: ['kill'], Deaths: ['death'] },
    hasHeadshots: true,
    overlayCorner: 'bottom right',
    notice:
      "LitePulse isn't endorsed by or affiliated with Valve. Counter-Strike is a trademark of Valve Corporation.",
  },
  tarkov: {
    name: 'Escape from Tarkov',
    nickname: 'EFT',
    process: 'EscapeFromTarkov.exe',
    starter: 'EscapeFromTarkov.exe',
    steamId: 3932890,
    isBeta: true,
    detects: ['kill', 'death'],
    finds: 'kills and deaths',
    hint: "After each raid, look through your whole kill list. That's how LitePulse finds your kills.",
    counts: { Kills: ['kill'], Deaths: ['death'] },
    hasHeadshots: false,
    overlayCorner: 'bottom right',
    notice:
      "LitePulse isn't endorsed by or affiliated with Battlestate Games. Escape from Tarkov is a trademark of its owner.",
  },
  league: {
    name: 'League of Legends',
    nickname: 'LoL',
    process: 'League of Legends.exe',
    starter: 'LeagueClient.exe',
    riotId: 'league_of_legends.live',
    isBeta: true,
    detects: ['kill', 'death', 'assist'],
    finds: 'kills, deaths and assists',
    counts: { Kills: ['kill'], Deaths: ['death'] },
    hasHeadshots: false,
    streaks: ['Kill', 'Double kill', 'Triple kill', 'Quadra kill', 'Pentakill'],
    overlayCorner: 'top left',
    notice: RIOT_NOTICE,
  },
  tft: {
    name: 'Teamfight Tactics',
    nickname: 'TFT',
    process: 'TFTClient-Win64-Shipping.exe',
    starter: 'TFTClient.exe',
    isBeta: true,
    detects: ['victory', 'knockout', 'win', 'loss'],
    finds: 'won and lost rounds, and the end of the match',
    counts: { Won: ['win', 'victory'], Lost: ['loss', 'knockout'] },
    hasHeadshots: false,
    overlayCorner: 'top left',
    notice: RIOT_NOTICE,
  },
  aimlabs: {
    name: 'Aimlabs',
    nickname: 'Aim Lab',
    process: 'AimLab_tb.exe',
    starter: 'AimLab_tb.exe',
    steamId: 714010,
    isBeta: true,
    detects: ['task'],
    finds: 'the start and end of each task',
    counts: { Tasks: ['task'] },
    hasHeadshots: false,
    overlayCorner: 'bottom right',
    notice:
      "LitePulse isn't endorsed by or affiliated with Statespace. Aimlabs is a trademark of State Space Labs, Inc.",
  },
}
