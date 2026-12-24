import { memo } from 'react'
import type { Video } from '../../shared/library.ts'
import { EventCounts } from '../components/events.tsx'
import { useGameFilter } from '../library/GameFilter.tsx'
import { Preview, usePreview } from '../library/Preview.tsx'
import { Thumbnail } from '../library/Thumbnail.tsx'
import styles from './ClipPicker.module.css'

interface ClipPickerProps {
  clips: Video[]
  /** The ones that are in the montage, in its order. */
  chosen: string[]
  onToggle: (clip: Video) => void
}

/** All clips, for choosing the ones that go into a montage. */
export const ClipPicker = memo(function ClipPicker({ clips, chosen, onToggle }: ClipPickerProps) {
  const [gameFilter, shown] = useGameFilter(clips)
  return (
    <section className={styles.picker} aria-label="Clips">
      <header>
        <h2>Clips</h2>
        {gameFilter}
      </header>
      <ul>
        {shown.map((clip) => (
          <Item
            key={clip.id}
            clip={clip}
            place={chosen.indexOf(clip.id) + 1}
            onClick={() => onToggle(clip)}
          />
        ))}
      </ul>
    </section>
  )
})

interface ItemProps {
  clip: Video
  /** From 1 on, or 0 if it isn't in the montage. */
  place: number
  onClick: () => void
}

function Item({ clip, place, onClick }: ItemProps) {
  const [isPlaying, hover] = usePreview()
  return (
    <li {...hover}>
      <button type="button" aria-pressed={place > 0} onClick={onClick}>
        <Thumbnail video={clip}>
          {isPlaying && <Preview id={clip.id} />}
          {place > 0 && <span className={`${styles.place} number`}>{place}</span>}
        </Thumbnail>
        <span className={styles.text}>
          <span className={styles.title}>{clip.title}</span>
          <span className="facts">
            <EventCounts events={clip.events} />
          </span>
        </span>
      </button>
    </li>
  )
}
