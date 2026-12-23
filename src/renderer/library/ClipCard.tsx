import { useRef, useState } from 'react'
import type { Video } from '../../shared/library.ts'
import { useVideoFile } from '../components/useVideoFile.ts'
import { formatClock, formatTime, summarize } from '../format.ts'
import styles from './ClipCard.module.css'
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
        className={styles.picture}
        aria-label={`Open ${video.title}`}
        draggable
        onDragStart={(event) => {
          event.preventDefault()
          window.litepulse.call('dragVideo', video.id)
        }}
        onClick={onOpen}
      >
        <img src={`media://picture/${video.id}`} alt="" loading="lazy" draggable={false} />
        {isPlaying && <Preview id={video.id} />}
        <span className={`${styles.duration} number`}>{formatTime(video.duration)}</span>
      </button>
      <div className={styles.text}>
        <p className={styles.title} title={video.title}>
          {video.title}
        </p>
        <p className="quiet">
          {[formatClock(video.createdAt), summarize(video.events)].filter(Boolean).join(', ')}
        </p>
      </div>
      <div className={styles.actions}>
        <StarButton video={video} />
        <VideoMenu video={video} />
      </div>
    </li>
  )
}

function Preview({ id }: { id: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  useVideoFile(ref, id)
  return <video ref={ref} autoPlay loop muted disablePictureInPicture />
}
