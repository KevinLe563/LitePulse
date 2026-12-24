import { CircleCheck, FolderOpen, Layers, Plus, Star, Trash2 } from 'lucide-react'
import { type MouseEvent, type ReactNode, useEffect, useState } from 'react'
import { GAME_IDS } from '../../shared/games.ts'
import type { Video } from '../../shared/library.ts'
import { formatDay, formatSize } from '../format.ts'
import { call, useAppState } from '../state.tsx'
import { ClipCard } from './ClipCard.tsx'
import { useGameFilter } from './GameFilter.tsx'
import styles from './LibraryPage.module.css'
import { RecordingRow } from './RecordingRow.tsx'
import { useSelection } from './useSelection.ts'
import { deleteVideos } from './VideoActions.tsx'

interface LibraryPageProps {
  kind: 'clips' | 'recordings' | 'montages'
  onOpen: (id: string) => void
  onChooseGames: () => void
  /** Starts a montage or goes on with it, after adding some clips. */
  onOpenBuilder: (clips?: Video[]) => void
}

export function LibraryPage(props: LibraryPageProps) {
  const { kind, onOpen, onChooseGames, onOpenBuilder } = props
  const state = useAppState()
  const [starredOnly, setStarredOnly] = useState(false)
  const [gameFilter, ofGame] = useGameFilter(
    state.videos.filter((video) => `${video.kind}s` === kind),
  )
  const videos = ofGame.filter((video) => video.starred || !starredOnly)
  const hasGames = GAME_IDS.some((id) => state.settings.games[id])
  const hasClips = state.videos.some((video) => video.kind === 'clip')
  const isUnfinished = state.montage.parts.length > 0
  const Item = kind === 'recordings' ? RecordingRow : ClipCard
  const { isSelecting, chosen, start, stop, chooseAll, toggle } = useSelection(videos)
  const deleteChosen = async () => {
    if (chosen.length > 0 && (await deleteVideos(chosen))) stop()
  }
  const buildWithChosen = () => {
    stop()
    // The oldest one comes first.
    onOpenBuilder(chosen.toReversed())
  }
  const newMontage = (
    <button type="button" className="button primary" onClick={() => onOpenBuilder()}>
      <Plus size={16} />
      {isUnfinished ? 'Continue montage' : 'New montage'}
    </button>
  )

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
        >
          {kind === 'clips' && (
            <button
              type="button"
              className="button plain"
              disabled={chosen.length === 0}
              onClick={buildWithChosen}
            >
              <Layers size={16} />
              {isUnfinished ? 'Add to montage' : 'Make montage'}
            </button>
          )}
        </SelectionBar>
      ) : (
        <header className={styles.header}>
          <h1>{TITLES[kind]}</h1>
          {gameFilter}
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
          {kind === 'montages' && videos.length > 0 && hasClips && newMontage}
        </header>
      )}
      {groupByDay(videos).map(([day, ofDay]) => (
        <section key={day} className={styles.day}>
          <h3>{day}</h3>
          <ul className={kind === 'recordings' ? styles.rows : styles.grid}>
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
              : hasGames || (kind === 'montages' && hasClips)
                ? EMPTY[kind]
                : 'Choose the games you play to get started'}
          </p>
          {!starredOnly && kind === 'montages' && hasClips && newMontage}
          {!starredOnly && !hasGames && !(kind === 'montages' && hasClips) && (
            <button type="button" className="button primary" onClick={onChooseGames}>
              Choose games
            </button>
          )}
        </div>
      )}
    </>
  )
}

const TITLES = { clips: 'Clips', recordings: 'Recordings', montages: 'Montages' }

const EMPTY = {
  clips: 'Play a match and your best moments show up here.',
  recordings: 'Play a match and the full recording shows up here.',
  montages: 'Put your best clips together and add some music.',
}

interface SelectionBarProps extends Pick<LibraryPageProps, 'kind'> {
  chosen: Video[]
  onChooseAll: () => void
  onDelete: () => void
  onCancel: () => void
  /** What else can be done with the chosen videos. */
  children: ReactNode
}

/** Takes the place of the header while the player is selecting videos. */
function SelectionBar(props: SelectionBarProps) {
  const { kind, chosen, onChooseAll, onDelete, onCancel, children } = props
  const size = chosen.reduce((sum, video) => sum + video.size, 0)
  return (
    <header className={`${styles.header} ${styles.selection}`}>
      <h1>{chosen.length > 0 ? `${chosen.length} selected` : `Select ${kind}`}</h1>
      <p className="quiet">{chosen.length > 0 && formatSize(size)}</p>
      <button type="button" className="button plain" onClick={onChooseAll}>
        <CircleCheck size={16} />
        Select all
      </button>
      {children}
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
