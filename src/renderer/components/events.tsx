import {
  Bookmark,
  CircleCheck,
  CircleX,
  createLucideIcon,
  Flag,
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
      d: 'M15.3 21.4a.9.9 0 0 0 .9-.9v-1.3a1.7 1.7 0 0 0 1.1-2.7 7.8 7.8 0 1 0-10.6 0 1.7 1.7 0 0 0 1.1 2.7v1.3a.9.9 0 0 0 .9.9z',
      key: 'skull',
    },
  ],
  ['circle', { cx: 9, cy: 11.6, r: 1.7, fill: 'currentColor', stroke: 'none', key: 'left' }],
  ['circle', { cx: 15, cy: 11.6, r: 1.7, fill: 'currentColor', stroke: 'none', key: 'right' }],
  ['path', { d: 'M12 14.6l-1.3 2.3h2.6z', fill: 'currentColor', stroke: 'none', key: 'nose' }],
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

/** Shows where a task was over. */
export const TaskEndIcon = Flag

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
