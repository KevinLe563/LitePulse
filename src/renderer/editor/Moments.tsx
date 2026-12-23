import { Plus } from 'lucide-react'
import { type ClipPlan, planClips } from '../../shared/clips.ts'
import { describeEvents } from '../../shared/events.ts'
import type { Segment, Video } from '../../shared/library.ts'
import type { AutoClipRules } from '../../shared/settings.ts'
import { formatTime, summarize } from '../format.ts'
import styles from './Moments.module.css'

/** Everything that happened in a video, with some room before and after. */
export function findMoments(video: Video, rules: AutoClipRules): ClipPlan[] {
  const everything = { enabled: true, kills: true, deaths: true, assists: true }
  return planClips(video.events, { ...rules, ...everything, minKills: 1, headshotsOnly: false })
}

interface MomentsProps {
  moments: ClipPlan[]
  /** Called with the part of the video that shows the moment. */
  onPick: (part: Segment) => void
  onAdd: (part: Segment) => void
}

export function Moments({ moments, onPick, onAdd }: MomentsProps) {
  return (
    <section className={styles.moments} aria-label="Moments">
      <h2>Moments</h2>
      <p className="quiet">Pick one to cut it out, or add several to join them.</p>
      <ul>
        {moments.map((moment) => (
          <li key={moment.start}>
            <button type="button" className={styles.pick} onClick={() => onPick(moment)}>
              <span className="quiet number">{formatTime(moment.events[0].time)}</span>
              <span>
                {describeEvents(moment.events)}
                {moment.events.length > 1 && (
                  <small className="quiet">{summarize(moment.events)}</small>
                )}
              </span>
            </button>
            <button
              type="button"
              className="button plain icon"
              title="Add to the clip"
              aria-label={`Add ${describeEvents(moment.events)} to the clip`}
              onClick={() => onAdd(moment)}
            >
              <Plus size={16} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
