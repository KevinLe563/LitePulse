import { Backpack, Bomb, Crosshair, Hexagon, type LucideIcon, Swords, Target } from 'lucide-react'
import type { GameId } from '../../shared/games.ts'
import { ProgramIcon } from './ProgramIcon.tsx'

/** Drawn, because the makers of the games don't allow others to use their logos. */
const DRAWN: Record<GameId, LucideIcon> = {
  valorant: Crosshair,
  cs2: Bomb,
  tarkov: Backpack,
  league: Swords,
  tft: Hexagon,
  aimlabs: Target,
}

/** The icon that Windows shows for a game, or a drawn one if the game isn't installed. */
export function GameIcon({ game }: { game: GameId }) {
  return <ProgramIcon address={`media://icon/${game}`} drawn={DRAWN[game]} />
}
