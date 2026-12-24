import { EventCounts } from '../components/events.tsx'
import { formatClock } from '../format.ts'
import styles from './ClipCard.module.css'
import { DiscordButton } from './DiscordButton.tsx'
import { Preview, usePreview } from './Preview.tsx'
import { Thumbnail } from './Thumbnail.tsx'
import { asCheckbox, type VideoItemProps } from './useSelection.ts'
import { StarButton, VideoMenu } from './VideoActions.tsx'

export function ClipCard({ video, isSelected, onClick }: VideoItemProps) {
  const isSelecting = isSelected !== undefined
  const [isPlaying, hover] = usePreview()

  return (
    <li className={styles.card} {...hover}>
      <button
        type="button"
        className={styles.open}
        {...asCheckbox(isSelected)}
        draggable={!isSelecting}
        onDragStart={(event) => {
          event.preventDefault()
          window.litepulse.call('dragVideo', video.id)
        }}
        onClick={onClick}
      >
        <Thumbnail video={video} isSelected={isSelected}>
          {isPlaying && <Preview id={video.id} />}
        </Thumbnail>
        <span className={styles.title} title={video.title}>
          {video.title}
        </span>
        <span className="facts">
          <span>{formatClock(video.createdAt)}</span>
          <EventCounts events={video.events} />
        </span>
      </button>
      <div className={styles.star} inert={isSelecting}>
        <StarButton video={video} />
      </div>
      {!isSelecting && (
        <div className={styles.menu}>
          <DiscordButton video={video} />
          <VideoMenu video={video} />
        </div>
      )}
    </li>
  )
}
