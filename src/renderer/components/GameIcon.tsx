import { Backpack, Bomb, Crosshair, Hexagon, type LucideIcon, Swords, Target } from 'lucide-react'
import { useState } from 'react'
import type { GameId } from '../../shared/games.ts'
import styles from './GameIcon.module.css'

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
  const [isInstalled, setInstalled] = useState(true)
  if (isInstalled) {
    const address = `media://icon/${game}`
    return <img className={styles.icon} src={address} alt="" onError={() => setInstalled(false)} />
  }
  const Icon = DRAWN[game]
  return (
    <span className={`${styles.icon} ${styles.drawn}`}>
      <Icon size={19} />
    </span>
  )
}
