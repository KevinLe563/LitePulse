import { useRef, useState } from 'react'
import { EventCounts } from '../components/events.tsx'
import { useVideoFile } from '../components/useVideoFile.ts'
import { formatClock } from '../format.ts'
import styles from './ClipCard.module.css'
import { Thumbnail } from './Thumbnail.tsx'
import { asCheckbox, type VideoItemProps } from './useSelection.ts'
import { StarButton, VideoMenu } from './VideoActions.tsx'

/** Resting the mouse on a clip for this long plays it. */
const PREVIEW_DELAY = 350

export function ClipCard({ video, isSelected, onClick }: VideoItemProps) {
  const isSelecting = isSelected !== undefined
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
          <VideoMenu video={video} />
        </div>
      )}
    </li>
  )
}

function Preview({ id }: { id: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  useVideoFile(ref, id)
  return <video ref={ref} autoPlay loop muted disablePictureInPicture />
}
