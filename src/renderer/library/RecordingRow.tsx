import { EventCounts } from '../components/events.tsx'
import { formatClock, formatSize } from '../format.ts'
import styles from './RecordingRow.module.css'
import { Thumbnail } from './Thumbnail.tsx'
import { asCheckbox, type VideoItemProps } from './useSelection.ts'
import { StarButton, VideoMenu } from './VideoActions.tsx'

export function RecordingRow({ video, isSelected, onClick }: VideoItemProps) {
  return (
    <li className={styles.row}>
      <button type="button" className={styles.open} {...asCheckbox(isSelected)} onClick={onClick}>
        <Thumbnail video={video} isSelected={isSelected} />
        <span className={styles.text}>
          <span className={styles.title}>{video.title}</span>
          <span className="facts number">
            <span>{formatClock(video.createdAt)}</span>
            <span>{formatSize(video.size)}</span>
          </span>
        </span>
        <EventCounts events={video.events} />
      </button>
      <div className={styles.actions} inert={isSelected !== undefined}>
        <StarButton video={video} />
        <VideoMenu video={video} />
      </div>
    </li>
  )
}
