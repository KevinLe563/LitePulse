import { CircleCheck, FolderOpen, Star, Trash2 } from 'lucide-react'
import { type MouseEvent, useEffect, useState } from 'react'
import { GAME_IDS, GAMES, type GameId } from '../../shared/games.ts'
import type { Video } from '../../shared/library.ts'
import { Select } from '../components/Select.tsx'
import { formatDay, formatSize } from '../format.ts'
import { call, useAppState } from '../state.tsx'
import { ClipCard } from './ClipCard.tsx'
import styles from './LibraryPage.module.css'
import { RecordingRow } from './RecordingRow.tsx'
import { useSelection } from './useSelection.ts'
import { deleteVideos } from './VideoActions.tsx'

interface LibraryPageProps {
  kind: 'clips' | 'recordings'
  onOpen: (id: string) => void
  onChooseGames: () => void
}

export function LibraryPage({ kind, onOpen, onChooseGames }: LibraryPageProps) {
  const state = useAppState()
  const [game, setGame] = useState<GameFilter>('all')
  const [starredOnly, setStarredOnly] = useState(false)
  const all = state.videos.filter((video) => `${video.kind}s` === kind)
  const games = GAME_FILTERS.filter(({ value }) => all.some((video) => gameOf(video) === value))
  const canFilter = games.length > 1
  const isGone = !games.some(({ value }) => value === game)
  // After the last video of a game is deleted, the list has all games again.
  if (game !== 'all' && (isGone || !canFilter)) setGame('all')
  const videos = all.filter(
    (video) => (game === 'all' || gameOf(video) === game) && (video.starred || !starredOnly),
  )
  const hasGames = GAME_IDS.some((id) => state.settings.games[id])
  const Item = kind === 'clips' ? ClipCard : RecordingRow
  const { isSelecting, chosen, start, stop, chooseAll, toggle } = useSelection(videos)
  const deleteChosen = async () => {
    if (chosen.length > 0 && (await deleteVideos(chosen))) stop()
  }

  const onClick = ({ ctrlKey, shiftKey }: MouseEvent, id: string) => {
    if (isSelecting || ctrlKey || shiftKey) toggle(id, shiftKey)
    else onOpen(id)
  }
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.target as Element).closest('dialog, [popover]')) return
      if (event.ctrlKey && event.key.toLowerCase() === 'a') chooseAll()
      else if (isSelecting && event.key === 'Delete') void deleteChosen()
      else if (isSelecting && event.key === 'Escape') stop()
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  return (
    <>
      {isSelecting ? (
        <SelectionBar
          kind={kind}
          chosen={chosen}
          onChooseAll={chooseAll}
          onDelete={deleteChosen}
          onCancel={stop}
        />
      ) : (
        <header className={styles.header}>
          <h1>{kind === 'clips' ? 'Clips' : 'Recordings'}</h1>
          {canFilter && (
            <Select
              label="Game"
              value={game}
              options={[{ value: 'all', name: 'All games' }, ...games]}
              onChange={setGame}
            />
          )}
          <button
            type="button"
            className="button plain"
            aria-pressed={starredOnly}
            onClick={() => setStarredOnly(!starredOnly)}
          >
            <Star size={16} fill={starredOnly ? 'currentColor' : 'none'} />
            Starred
          </button>
          {videos.length > 0 && (
            <button type="button" className="button plain" onClick={start}>
              <CircleCheck size={16} />
              Select
            </button>
          )}
          <button type="button" className="button plain" onClick={() => call('openFolder')}>
            <FolderOpen size={16} />
            Open folder
          </button>
        </header>
      )}
      {groupByDay(videos).map(([day, ofDay]) => (
        <section key={day} className={styles.day}>
          <h3>{day}</h3>
          <ul className={kind === 'clips' ? styles.grid : styles.rows}>
            {ofDay.map((video) => (
              <Item
                key={video.id}
                video={video}
                isSelected={isSelecting ? chosen.includes(video) : undefined}
                onClick={(event) => onClick(event, video.id)}
              />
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
              : hasGames
                ? EMPTY[kind]
                : 'Choose the games you play to get started'}
          </p>
          {!starredOnly && !hasGames && (
            <button type="button" className="button primary" onClick={onChooseGames}>
              Choose games
            </button>
          )}
        </div>
      )}
    </>
  )
}

type GameFilter = GameId | 'other' | 'all'

const GAME_FILTERS: Array<{ value: GameFilter; name: string }> = [
  ...GAME_IDS.map((game) => ({ value: game, name: GAMES[game].name })),
  { value: 'other', name: 'Other' },
]

/** Nobody knows the game of a video that was copied into the folder. */
function gameOf(video: Video): GameFilter {
  return video.game ?? 'other'
}

const EMPTY = {
  clips: 'Play a match and your best moments show up here.',
  recordings: 'Play a match and the full recording shows up here.',
}

interface SelectionBarProps extends Pick<LibraryPageProps, 'kind'> {
  chosen: Video[]
  onChooseAll: () => void
  onDelete: () => void
  onCancel: () => void
}

/** Takes the place of the header while the player is selecting videos. */
function SelectionBar({ kind, chosen, onChooseAll, onDelete, onCancel }: SelectionBarProps) {
  const size = chosen.reduce((sum, video) => sum + video.size, 0)
  return (
    <header className={`${styles.header} ${styles.selection}`}>
      <h1>{chosen.length > 0 ? `${chosen.length} selected` : `Select ${kind}`}</h1>
      <p className="quiet">{chosen.length > 0 && formatSize(size)}</p>
      <button type="button" className="button plain" onClick={onChooseAll}>
        <CircleCheck size={16} />
        Select all
      </button>
      <button
        type="button"
        className="button plain"
        disabled={chosen.length === 0}
        onClick={onDelete}
      >
        <Trash2 size={16} />
        Delete
      </button>
      <button type="button" className="button plain" onClick={onCancel}>
        Cancel
      </button>
    </header>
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
