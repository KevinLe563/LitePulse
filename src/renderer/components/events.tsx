import {
  Bookmark,
  CircleCheck,
  CircleX,
  createLucideIcon,
  Handshake,
  type LucideIcon,
  Trophy,
} from 'lucide-react'
import { countEvents, type GameEvent, type GameEventKind } from '../../shared/events.ts'
import { summarize } from '../format.ts'
import styles from './events.module.css'

/** Lucide has these too, but they are hard to recognise at the size of a letter. */
const Crosshair = createLucideIcon('crosshair', [
  ['circle', { cx: 12, cy: 12, r: 6.5, key: 'ring' }],
  ['path', { d: 'M12 2v7M12 15v7M2 12h7M15 12h7', key: 'lines' }],
])
const Skull = createLucideIcon('skull', [
  [
    'path',
    {
      d: 'M15 22.5a1.5 1.5 0 0 0 1.5-1.5v-1a2.4 2.4 0 0 0 1.8-3.2 8.8 8.8 0 1 0-12.6 0A2.4 2.4 0 0 0 7.5 20v1A1.5 1.5 0 0 0 9 22.5zM8.7 9.7a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6zM15.3 9.7a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6zM12 15.3l-1.2 2.2h2.4z',
      fill: 'currentColor',
      fillRule: 'evenodd',
      stroke: 'none',
      key: 'skull',
    },
  ],
])

const Target = createLucideIcon('target', [
  ['circle', { cx: 12, cy: 12, r: 9, key: 'ring' }],
  ['circle', { cx: 12, cy: 12, r: 3.8, fill: 'currentColor', stroke: 'none', key: 'middle' }],
])

const ICONS: Record<GameEventKind, LucideIcon> = {
  kill: Crosshair,
  death: Skull,
  assist: Handshake,
  victory: Trophy,
  knockout: Skull,
  win: CircleCheck,
  loss: CircleX,
  task: Target,
  bookmark: Bookmark,
}

export function EventIcon({ kind, size = 15 }: { kind: GameEventKind; size?: number }) {
  const Icon = ICONS[kind]
  return <Icon size={size} />
}

/** What has happened, as icons with numbers. */
export function EventCounts({ events }: { events: GameEvent[] }) {
  const text = summarize(events)
  if (!text) return null
  return (
    <span className={`${styles.counts} number`} role="img" aria-label={text} title={text}>
      {countEvents(events)
        .filter(([kind]) => kind !== 'bookmark')
        .map(([kind, amount]) => (
          <span key={kind} data-kind={kind}>
            <EventIcon kind={kind} />
            {amount}
          </span>
        ))}
    </span>
  )
}
