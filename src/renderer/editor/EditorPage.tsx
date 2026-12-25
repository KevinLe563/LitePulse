import { ArrowLeft, Undo2 } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import type { ClipPlan } from '../../shared/clips.ts'
import { describeEvents, eventsBetween } from '../../shared/events.ts'
import type { Segment, Video } from '../../shared/library.ts'
import { DEFAULT_GAME_SETTINGS } from '../../shared/settings.ts'
import { showToast } from '../components/toasts.tsx'
import { formatClock, formatDay } from '../format.ts'
import { DiscordButton } from '../library/DiscordButton.tsx'
import { StarButton, VideoMenu } from '../library/VideoActions.tsx'
import { call, useAppState } from '../state.tsx'
import styles from './EditorPage.module.css'
import { findMoments, Moments } from './Moments.tsx'
import { Player, toggleFullscreen } from './Player.tsx'
import {
  addPart,
  endPartAt,
  isWhole,
  lengthOf,
  type Parts,
  partWith,
  removeMoment,
  startPartAt,
} from './parts.ts'
import { SaveBar } from './SaveBar.tsx'
import { Timeline } from './Timeline.tsx'
import { useHistory } from './useHistory.ts'
import { useKeys } from './useKeys.ts'
import { usePageTurning } from './usePageTurning.ts'
import { usePlayer } from './usePlayer.ts'
import { type View, viewAround } from './view.ts'

interface EditorPageProps {
  video: Video
  onOpen: (id: string) => void
  onClose: () => void
}

export function EditorPage({ video, onOpen, onClose }: EditorPageProps) {
  const { duration, events, game } = video
  const { settings } = useAppState()
  const [view, setView] = useState<View>({ start: 0, end: duration })
  const edit = useHistory<Parts>([{ start: 0, end: duration }])
  const parts = edit.value
  const isUncut = isWhole(parts, duration)
  const player = usePlayer(video.id, parts)
  const { position, isPlaying, seek, play } = player
  const frame = useRef<HTMLDivElement>(null)
  const { autoClip: rules } =
    (game && settings.games[game]) ?? DEFAULT_GAME_SETTINGS[game ?? 'valorant']
  const moments = useMemo(() => findMoments(video, rules), [video, rules])

  usePageTurning({ position, isPlaying, view, onViewChange: setView, duration })
  const jump = (seconds: number) => seek(Math.max(0, Math.min(duration, position.get() + seconds)))
  const setStart = () => edit.change(startPartAt(parts, position.get(), duration))
  const setEnd = () => edit.change(endPartAt(parts, position.get()))
  const show = (part: Segment) => {
    setView(viewAround(part, duration))
    seek(part.start)
    play()
  }
  const pick = (moment: ClipPlan) => {
    const part = isUncut ? undefined : partWith(parts, moment)
    // What the player has changed about a chosen moment stays the way it is.
    if (!part) edit.change([{ start: moment.start, end: moment.end }])
    show(part ?? moment)
  }
  const toggle = (moment: ClipPlan) => {
    if (isUncut) edit.change([{ start: moment.start, end: moment.end }])
    else if (!partWith(parts, moment)) edit.change(addPart(parts, moment))
    else {
      const rest = removeMoment(parts, moment, moments)
      edit.change(rest.length > 0 ? rest : [{ start: 0, end: duration }])
    }
  }

  useKeys({
    ' ': player.toggle,
    ArrowLeft: () => jump(-5),
    ArrowRight: () => jump(5),
    'shift+ArrowLeft': () => jump(-10),
    'shift+ArrowRight': () => jump(10),
    ',': () => jump(-1 / settings.fps),
    '.': () => jump(1 / settings.fps),
    i: setStart,
    o: setEnd,
    f: () => toggleFullscreen(frame),
    'ctrl+z': edit.undo,
    'ctrl+y': edit.redo,
    Escape: () => (document.fullscreenElement ? toggleFullscreen(frame) : onClose()),
  })

  const save = async (title: string) => {
    player.ref.current?.pause()
    const id = await call('saveClip', { videoId: video.id, title, parts })
    if (id) showToast(`Saved “${title}”`, { label: 'Open', run: () => onOpen(id) })
  }
  const kept = parts.flatMap(({ start, end }) => eventsBetween(events, start, end))

  return (
    <div className={styles.editor}>
      <header className={styles.header}>
        <button
          type="button"
          className="button plain icon"
          title="Back"
          aria-label="Back"
          onClick={onClose}
        >
          <ArrowLeft size={16} />
        </button>
        <h2>{video.title}</h2>
        <p className="facts">
          <span>{formatDay(video.createdAt)}</span>
          <span>{formatClock(video.createdAt)}</span>
        </p>
        {/* It would copy all of the clip, which isn't what somebody wants who is cutting it. */}
        {video.kind !== 'recording' && isUncut && <DiscordButton video={video} hasLabel />}
        <StarButton video={video} />
        <VideoMenu video={video} />
      </header>

      <div className={styles.stage} data-panel={moments.length > 1}>
        <Player frame={frame} player={player} duration={duration}>
          {/* biome-ignore lint/a11y/useMediaCaption: Recordings of games have no captions. */}
          <video ref={player.ref} preload="auto" disablePictureInPicture />
        </Player>
        {moments.length > 1 && (
          <Moments
            game={game}
            moments={moments}
            chosen={isUncut ? [] : moments.filter((moment) => partWith(parts, moment))}
            onPick={pick}
            onToggle={toggle}
          />
        )}
      </div>

      <Timeline
        duration={duration}
        events={events}
        parts={parts}
        position={position}
        view={view}
        onViewChange={setView}
        onSeek={seek}
        onPartsChange={edit.change}
      />

      <footer className={styles.footer}>
        <button type="button" className="button" title="Set start (I)" onClick={setStart}>
          Set start
        </button>
        <button type="button" className="button" title="Set end (O)" onClick={setEnd}>
          Set end
        </button>
        {edit.undo && (
          <button
            type="button"
            className="button plain icon"
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            onClick={edit.undo}
          >
            <Undo2 size={16} />
          </button>
        )}
        <span className={styles.spacer} />
        {isUncut ? (
          <p className="quiet">
            {moments.length > 1 ? 'Pick a moment or drag the edges' : 'Drag the edges to trim'}
          </p>
        ) : (
          <SaveBar
            kind="clip"
            suggestedTitle={kept.length > 0 ? describeEvents(kept, game) : video.title}
            length={lengthOf(parts)}
            onSave={save}
          />
        )}
      </footer>
    </div>
  )
}
