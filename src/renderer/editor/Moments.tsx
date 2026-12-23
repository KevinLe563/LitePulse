import { Check, Plus } from 'lucide-react'
import { type ClipPlan, planClips } from '../../shared/clips.ts'
import { describeEvents } from '../../shared/events.ts'
import type { GameId } from '../../shared/games.ts'
import type { Video } from '../../shared/library.ts'
import type { AutoClipRules } from '../../shared/settings.ts'
import { EventIcon } from '../components/events.tsx'
import { formatTime } from '../format.ts'
import styles from './Moments.module.css'

/** Everything that happened in a video, with some room before and after. */
export function findMoments({ events, duration }: Video, rules: AutoClipRules): ClipPlan[] {
  const everything = { enabled: true, kills: true, deaths: true, assists: true }
  return planClips(events, { ...rules, ...everything, minKills: 1, headshotsOnly: false }).map(
    (moment) => ({ ...moment, end: Math.min(moment.end, duration) }),
  )
}

interface MomentsProps {
  game?: GameId
  moments: ClipPlan[]
  /** The ones that are in the clip. */
  chosen: ClipPlan[]
  /** Makes a clip of one moment. */
  onPick: (moment: ClipPlan) => void
  /** Adds a moment to the clip, or takes it out again. */
  onToggle: (moment: ClipPlan) => void
}

export function Moments({ game, moments, chosen, onPick, onToggle }: MomentsProps) {
  return (
    <section className={styles.moments} aria-label="Moments">
      <h2>Moments</h2>
      <ul>
        {moments.map((moment) => {
          const title = describeEvents(moment.events, game)
          const isChosen = chosen.includes(moment)
          return (
            <li key={moment.start} data-chosen={isChosen}>
              <button type="button" className={styles.pick} onClick={() => onPick(moment)}>
                <span className="quiet number">{formatTime(moment.events[0].time)}</span>
                <EventIcon kind={kindOf(moment)} />
                {title}
              </button>
              <button
                type="button"
                className={`button plain icon ${styles.toggle}`}
                title={isChosen ? 'Remove from clip' : 'Add to clip'}
                aria-label={isChosen ? `Remove ${title} from clip` : `Add ${title} to clip`}
                onClick={() => onToggle(moment)}
              >
                {isChosen ? <Check size={16} /> : <Plus size={16} />}
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** What a moment is named after. */
function kindOf({ events }: ClipPlan) {
  const kinds = events.map((event) => event.kind)
  return kinds.includes('kill') ? 'kill' : kinds.includes('death') ? 'death' : 'assist'
}
