import { FolderOpen, Star } from 'lucide-react'
import { useState } from 'react'
import type { Video } from '../../shared/library.ts'
import { Pulse } from '../components/Pulse.tsx'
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
          Starred only
        </button>
        <button type="button" className="button plain" onClick={() => call('openFolder')}>
          <FolderOpen size={16} />
          Open folder
        </button>
      </header>
      {groupByDay(videos).map(([day, ofDay]) => (
        <section key={day} className={styles.day}>
          <h2 className="quiet">{day}</h2>
          <ul className={kind === 'clips' ? styles.grid : styles.rows}>
            {ofDay.map((video) => (
              <Item key={video.id} video={video} onOpen={() => onOpen(video.id)} />
            ))}
          </ul>
        </section>
      ))}
      {videos.length === 0 &&
        (starredOnly ? (
          <p className={styles.nothing}>
            Nothing here has a star yet. Starred videos are never deleted to free up space.
          </p>
        ) : (
          <Empty kind={kind} />
        ))}
    </>
  )
}

function groupByDay(videos: Video[]): Array<[string, Video[]]> {
  const days = new Map<string, Video[]>()
  for (const video of videos) {
    const day = formatDay(video.createdAt)
    days.set(day, [...(days.get(day) ?? []), video])
  }
  return [...days]
}

/** What a good round looks like, to show what the lines in the library mean. */
const EXAMPLE = [
  { kind: 'kill', time: 14 },
  { kind: 'kill', time: 32, headshot: true },
  { kind: 'kill', time: 37 },
  { kind: 'kill', time: 42 },
  { kind: 'death', time: 58 },
  { kind: 'kill', time: 80 },
] as const

function Empty({ kind }: { kind: 'clips' | 'recordings' }) {
  return (
    <div className={styles.empty}>
      <div className={styles.example}>
        <Pulse events={[...EXAMPLE]} range={{ start: 0, end: 96 }} />
      </div>
      <h2>{kind === 'clips' ? 'No clips yet' : 'No recordings yet'}</h2>
      <p className="quiet">
        {kind === 'clips'
          ? 'Open VALORANT and play. LitePulse records the match, spots your kills and deaths, and saves the best moments here. Settings decide which moments those are.'
          : 'Open VALORANT and play. The whole session ends up here, with a line that goes up at each kill and down at each death.'}
      </p>
    </div>
  )
}
