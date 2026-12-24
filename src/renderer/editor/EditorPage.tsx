import { ArrowLeft, Undo2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ClipPlan } from '../../shared/clips.ts'
import { describeEvents, eventsBetween } from '../../shared/events.ts'
import type { Segment, Video } from '../../shared/library.ts'
import { DEFAULT_GAME_SETTINGS } from '../../shared/settings.ts'
import { showToast } from '../components/toasts.tsx'
import { formatClock, formatDay } from '../format.ts'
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
import { usePlayer } from './usePlayer.ts'
import { moveView, type View, viewAround } from './view.ts'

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
  const { time, isPlaying, seek, play } = player
  const frame = useRef<HTMLDivElement>(null)
  const { autoClip: rules } =
    (game && settings.games[game]) ?? DEFAULT_GAME_SETTINGS[game ?? 'valorant']
  const moments = useMemo(() => findMoments(video, rules), [video, rules])

  // The timeline turns the page when the playhead reaches its end.
  useEffect(() => {
    if (!isPlaying || (time >= view.start && time <= view.end)) return
    const next = moveView(view, time - 0.05 * (view.end - view.start), duration)
    // The last page stays, even if the file goes on for a moment.
    if (next.start !== view.start) setView(next)
  }, [isPlaying, time, view, duration])

  const jump = (seconds: number) => seek(Math.max(0, Math.min(duration, time + seconds)))
  const setStart = () => edit.change(startPartAt(parts, time, duration))
  const setEnd = () => edit.change(endPartAt(parts, time))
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

  const keys: Record<string, (() => void) | undefined> = {
    ' ': player.toggle,
    ArrowLeft: () => jump(-1),
    ArrowRight: () => jump(1),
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
  }
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (target.closest('dialog, [popover], option, input:not([type="range"])')) return
      if (target.matches('[aria-label="Volume"]') && event.key.startsWith('Arrow')) return
      const name = event.key.length === 1 ? event.key.toLowerCase() : event.key
      const action = keys[`${event.ctrlKey ? 'ctrl+' : ''}${event.shiftKey ? 'shift+' : ''}${name}`]
      if (!action) return
      event.preventDefault()
      action()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })
  useEffect(() => {
    // Keys are for the video. If a button or menu kept the focus after a click, the next key
    // would only put a ring around it.
    const onClick = ({ detail }: MouseEvent) => {
      const isByMouse = detail > 0
      const { activeElement } = document
      if (isByMouse && activeElement?.matches('button, select'))
        (activeElement as HTMLElement).blur()
    }
    window.addEventListener('click', onClick)
    return () => window.removeEventListener('click', onClick)
  }, [])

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
        <StarButton video={video} />
        <VideoMenu video={video} />
      </header>

      <div className={styles.stage} data-moments={moments.length > 1}>
        <Player frame={frame} player={player} duration={duration} />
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
        time={time}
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
            suggestedTitle={kept.length > 0 ? describeEvents(kept, game) : video.title}
            length={lengthOf(parts)}
            onSave={save}
          />
        )}
      </footer>
    </div>
  )
}
