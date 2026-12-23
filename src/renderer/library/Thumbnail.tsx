import { Check } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Video } from '../../shared/library.ts'
import { formatTime } from '../format.ts'
import styles from './Thumbnail.module.css'

interface ThumbnailProps {
  video: Video
  /** Left out unless the player is selecting videos. */
  isSelected?: boolean
  children?: ReactNode
}

/** The picture of a video, with its length in the corner. The children go on top. */
export function Thumbnail({ video, isSelected, children }: ThumbnailProps) {
  return (
    <span className={styles.thumbnail} data-selected={isSelected}>
      <img src={`media://picture/${video.id}`} alt="" loading="lazy" draggable={false} />
      {children}
      <span className={`${styles.duration} number`}>{formatTime(video.duration)}</span>
      {isSelected !== undefined && (
        <span className={styles.check}>{isSelected && <Check size={15} />}</span>
      )}
    </span>
  )
}
