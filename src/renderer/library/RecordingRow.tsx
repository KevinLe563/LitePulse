import type { Video } from '../../shared/library.ts'
import { Pulse } from '../components/Pulse.tsx'
import { formatClock, formatSize, formatTime, summarize } from '../format.ts'
import styles from './RecordingRow.module.css'
import { StarButton, VideoMenu } from './VideoActions.tsx'

export function RecordingRow({ video, onOpen }: { video: Video; onOpen: () => void }) {
  return (
    <li className={styles.row}>
      <button type="button" className={styles.open} onClick={onOpen}>
        <img src={`media://picture/${video.id}`} alt="" loading="lazy" draggable={false} />
        <span className={styles.text}>
          <span className={styles.title}>{video.title}</span>
          <span className="quiet number">
            {formatClock(video.createdAt)}, {formatTime(video.duration)}, {formatSize(video.size)}
          </span>
          <span className="quiet">{summarize(video.events) || 'No kills or deaths found'}</span>
        </span>
        <span className={styles.pulse}>
          <Pulse events={video.events} range={{ start: 0, end: video.duration }} />
        </span>
      </button>
      <div className={styles.actions}>
        <StarButton video={video} />
        <VideoMenu video={video} />
      </div>
    </li>
  )
}
