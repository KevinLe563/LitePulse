import { FolderOpen, Star } from 'lucide-react'
import { useState } from 'react'
import type { Video } from '../../shared/library.ts'
import { formatDay } from '../format.ts'
import { call, useAppState } from '../state.tsx'
import { ClipCard } from './ClipCard.tsx'
import styles from './LibraryPage.module.css'
import { RecordingRow } from './RecordingRow.tsx'

interface LibraryPageProps {
  kind: 'clips' | 'recordings'
  onOpen: (id: string) => void
}

export function LibraryPage({ kind, onOpen }: LibraryPageProps) {
  const state = useAppState()
  const [starredOnly, setStarredOnly] = useState(false)
  const all = state.videos.filter((video) => `${video.kind}s` === kind)
  const videos = starredOnly ? all.filter((video) => video.starred) : all
  const Item = kind === 'clips' ? ClipCard : RecordingRow

  return (
    <>
      <header className={styles.header}>
        <h1>{kind === 'clips' ? 'Clips' : 'Recordings'}</h1>
        <button
          type="button"
          className="button plain"
          aria-pressed={starredOnly}
          onClick={() => setStarredOnly(!starredOnly)}
        >
          <Star size={16} fill={starredOnly ? 'currentColor' : 'none'} />
          Starred
        </button>
        <button type="button" className="button plain" onClick={() => call('openFolder')}>
          <FolderOpen size={16} />
          Open folder
        </button>
      </header>
      {groupByDay(videos).map(([day, ofDay]) => (
        <section key={day} className={styles.day}>
          <h3>{day}</h3>
          <ul className={kind === 'clips' ? styles.grid : styles.rows}>
            {ofDay.map((video) => (
              <Item key={video.id} video={video} onOpen={() => onOpen(video.id)} />
            ))}
          </ul>
        </section>
      ))}
      {videos.length === 0 && (
        <div className={styles.empty}>
          <h2>{starredOnly ? `No starred ${kind}` : `No ${kind} yet`}</h2>
          <p className="quiet">
            {starredOnly
              ? 'Star the ones you want to keep. They never get deleted to free up space.'
              : EMPTY[kind]}
          </p>
        </div>
      )}
    </>
  )
}

const EMPTY = {
  clips: 'Play a match and your best moments show up here.',
  recordings: 'Play a match and the full recording shows up here.',
}

function groupByDay(videos: Video[]): Array<[string, Video[]]> {
  const days = new Map<string, Video[]>()
  for (const video of videos) {
    const day = formatDay(video.createdAt)
    days.set(day, [...(days.get(day) ?? []), video])
  }
  return [...days]
}
