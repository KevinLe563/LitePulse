import type { ReactNode } from 'react'
import type { Video } from '../../shared/library.ts'
import { formatTime } from '../format.ts'
import styles from './Thumbnail.module.css'

/** The picture of a video, with its length in the corner. The children go on top. */
export function Thumbnail({ video, children }: { video: Video; children?: ReactNode }) {
  return (
    <span className={styles.thumbnail}>
      <img src={`media://picture/${video.id}`} alt="" loading="lazy" draggable={false} />
      {children}
      <span className={`${styles.duration} number`}>{formatTime(video.duration)}</span>
    </span>
  )
}
