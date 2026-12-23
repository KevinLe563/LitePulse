import type { Video } from '../../shared/library.ts'
import { EventCounts } from '../components/events.tsx'
import { formatClock, formatSize } from '../format.ts'
import styles from './RecordingRow.module.css'
import { Thumbnail } from './Thumbnail.tsx'
import { StarButton, VideoMenu } from './VideoActions.tsx'

export function RecordingRow({ video, onOpen }: { video: Video; onOpen: () => void }) {
  return (
    <li className={styles.row}>
      <button type="button" className={styles.open} onClick={onOpen}>
        <Thumbnail video={video} />
        <span className={styles.text}>
          <span className={styles.title}>{video.title}</span>
          <span className="facts number">
            <span>{formatClock(video.createdAt)}</span>
            <span>{formatSize(video.size)}</span>
          </span>
        </span>
        <EventCounts events={video.events} />
      </button>
      <div className={styles.actions}>
        <StarButton video={video} />
        <VideoMenu video={video} />
      </div>
    </li>
  )
}
