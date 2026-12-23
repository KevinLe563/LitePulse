import { useRef, useState } from 'react'
import type { Video } from '../../shared/library.ts'
import { EventCounts } from '../components/events.tsx'
import { useVideoFile } from '../components/useVideoFile.ts'
import { formatClock } from '../format.ts'
import styles from './ClipCard.module.css'
import { Thumbnail } from './Thumbnail.tsx'
import { StarButton, VideoMenu } from './VideoActions.tsx'

/** Resting the mouse on a clip for this long plays it. */
const PREVIEW_DELAY = 350

export function ClipCard({ video, onOpen }: { video: Video; onOpen: () => void }) {
  const [isPlaying, setIsPlaying] = useState(false)
  const timer = useRef<number>(undefined)
  const startPreview = () => {
    timer.current = window.setTimeout(() => setIsPlaying(true), PREVIEW_DELAY)
  }
  const stopPreview = () => {
    clearTimeout(timer.current)
    setIsPlaying(false)
  }

  return (
    <li className={styles.card} onMouseEnter={startPreview} onMouseLeave={stopPreview}>
      <button
        type="button"
        className={styles.open}
        aria-label={`Open ${video.title}`}
        draggable
        onDragStart={(event) => {
          event.preventDefault()
          window.litepulse.call('dragVideo', video.id)
        }}
        onClick={onOpen}
      >
        <Thumbnail video={video}>{isPlaying && <Preview id={video.id} />}</Thumbnail>
      </button>
      <div className={styles.star}>
        <StarButton video={video} />
      </div>
      <div className={styles.menu}>
        <VideoMenu video={video} />
      </div>
      <p className={styles.title} title={video.title}>
        {video.title}
      </p>
      <p className="facts">
        <span>{formatClock(video.createdAt)}</span>
        <EventCounts events={video.events} />
      </p>
    </li>
  )
}

function Preview({ id }: { id: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  useVideoFile(ref, id)
  return <video ref={ref} autoPlay loop muted disablePictureInPicture />
}
