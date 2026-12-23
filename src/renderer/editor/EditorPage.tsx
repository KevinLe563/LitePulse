import {
  ArrowLeft,
  ChevronFirst,
  ChevronLast,
  Maximize,
  Pause,
  Play,
  Redo2,
  RotateCcw,
  Scissors,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { describeEvents, eventsBetween } from '../../shared/events.ts'
import type { Segment, Video } from '../../shared/library.ts'
import { showToast } from '../components/toasts.tsx'
import { formatClock, formatDay, formatTime } from '../format.ts'
import { StarButton, VideoMenu } from '../library/VideoActions.tsx'
import { call, useAppState } from '../state.tsx'
import styles from './EditorPage.module.css'
import { findMoments, Moments } from './Moments.tsx'
import {
  addPart,
  endPartAt,
  isWhole,
  lengthOf,
  type Parts,
  partAt,
  removePart,
  splitAt,
  startPartAt,
} from './parts.ts'
import { SaveBar } from './SaveBar.tsx'
import { Overview, Timeline } from './Timeline.tsx'
import { useHistory } from './useHistory.ts'
import { usePlayer } from './usePlayer.ts'
import { moveView, type View, viewAround, zoomView } from './view.ts'

/** A longer video gets a second timeline that shows all of it. */
const LONG_VIDEO = 60

interface EditorPageProps {
  video: Video
  onOpen: (id: string) => void
  onClose: () => void
}

export function EditorPage({ video, onOpen, onClose }: EditorPageProps) {
  const { duration, events } = video
  const { settings } = useAppState()
  const player = usePlayer()
  const { time, isPlaying, seek, play, pause } = player
  const [isPreviewing, setIsPreviewing] = useState(false)
  const [view, setView] = useState<View>({ start: 0, end: duration })
  const edit = useHistory<Parts>([{ start: 0, end: duration }])
  const parts = edit.value
  const rules = settings.games[video.game].autoClip
  const moments = useMemo(() => findMoments(video, rules), [video, rules])

  // The preview jumps over everything that is cut out, and stops after the last part.
  useEffect(() => {
    if (!isPreviewing || !isPlaying) return
    const part = parts.find(({ end }) => time < end - 0.02)
    if (part && time < part.start) seek(part.start)
    if (!part) pause()
  }, [isPreviewing, isPlaying, parts, time, seek, pause])

  // The timeline turns the page when the playhead reaches its end.
  useEffect(() => {
    if (!isPlaying || (time >= view.start && time <= view.end)) return
    setView(moveView(view, time - 0.05 * (view.end - view.start), duration))
  }, [isPlaying, time, view, duration])

  const togglePlay = () => {
    setIsPreviewing(false)
    if (isPlaying) pause()
    else play()
  }
  const preview = () => {
    setIsPreviewing(true)
    seek(parts[0].start)
    play()
  }
  const jump = (seconds: number) => seek(Math.max(0, Math.min(duration, time + seconds)))
  const pick = (moment: Segment) => {
    const part = { start: moment.start, end: Math.min(moment.end, duration) }
    edit.change([part])
    setView(viewAround(part, duration))
    setIsPreviewing(false)
    seek(part.start)
    play()
  }
  const add = (moment: Segment) => {
    const part = { start: moment.start, end: Math.min(moment.end, duration) }
    edit.change(isWhole(parts, duration) ? [part] : addPart(parts, part))
    seek(part.start)
  }
  const actions = {
    startHere: () => edit.change(startPartAt(parts, time)),
    endHere: () => edit.change(endPartAt(parts, time)),
    split: () => edit.change(splitAt(parts, time)),
    remove: () => edit.change(removePart(parts, partAt(parts, time))),
    reset: () => edit.change([{ start: 0, end: duration }]),
  }

  const keys: Record<string, (() => void) | undefined> = {
    ' ': togglePlay,
    ArrowLeft: () => jump(-1),
    ArrowRight: () => jump(1),
    'shift+ArrowLeft': () => jump(-10),
    'shift+ArrowRight': () => jump(10),
    ',': () => jump(-1 / settings.fps),
    '.': () => jump(1 / settings.fps),
    i: actions.startHere,
    o: actions.endHere,
    s: actions.split,
    Delete: actions.remove,
    p: preview,
    'ctrl+z': edit.undo,
    'ctrl+y': edit.redo,
    Escape: onClose,
  }
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      const isVolume = target.matches('input[type="range"]')
      if (target.closest('dialog, [popover], input:not([type="range"])')) return
      if (isVolume && event.key.startsWith('Arrow')) return
      const name = event.key.length === 1 ? event.key.toLowerCase() : event.key
      const action = keys[`${event.ctrlKey ? 'ctrl+' : ''}${event.shiftKey ? 'shift+' : ''}${name}`]
      if (!action) return
      event.preventDefault()
      action()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  const save = async (title: string) => {
    pause()
    const id = await call('saveClip', { videoId: video.id, title, parts })
    if (id) showToast(`Saved “${title}”.`, { label: 'Open it', run: () => onOpen(id) })
  }
  const kept = parts.flatMap(({ start, end }) => eventsBetween(events, start, end))
  const timeline = { duration, events, parts, time, view, onViewChange: setView }
  const zoom = (factor: number) => setView(zoomView(view, time, factor, duration))

  return (
    <div className={styles.editor}>
      <header className={styles.header}>
        <button type="button" className="button plain" onClick={onClose}>
          <ArrowLeft size={17} />
          Back
        </button>
        <h2>{video.title}</h2>
        <span className="quiet">
          {formatDay(video.createdAt)}, {formatClock(video.createdAt)}
        </span>
        <StarButton video={video} />
        <VideoMenu video={video} />
      </header>

      <div className={styles.stage} data-moments={moments.length > 1}>
        {/* biome-ignore lint/a11y/useMediaCaption: Recordings of games have no captions. */}
        <video
          ref={player.ref}
          src={`media://video/${video.id}`}
          preload="auto"
          disablePictureInPicture
          onClick={togglePlay}
          onDoubleClick={() => toggleFullscreen(player.ref.current)}
        />
        {moments.length > 1 && <Moments moments={moments} onPick={pick} onAdd={add} />}
      </div>

      <div className={styles.controls}>
        <button
          type="button"
          className="button primary icon"
          title="Play or pause (Space)"
          aria-label={isPlaying ? 'Pause' : 'Play'}
          onClick={togglePlay}
        >
          {isPlaying ? (
            <Pause size={17} fill="currentColor" />
          ) : (
            <Play size={17} fill="currentColor" />
          )}
        </button>
        <span className={`${styles.time} number`}>
          {formatTime(time, true)} <span className="quiet">/ {formatTime(duration)}</span>
        </span>

        <button
          type="button"
          className="button"
          title="Start at the white line (I)"
          onClick={actions.startHere}
        >
          <ChevronFirst size={17} />
          Start here
        </button>
        <button
          type="button"
          className="button"
          title="End at the white line (O)"
          onClick={actions.endHere}
        >
          End here
          <ChevronLast size={17} />
        </button>
        <button
          type="button"
          className="button"
          title="Cut in two at the white line (S)"
          onClick={actions.split}
        >
          <Scissors size={16} />
          Split
        </button>
        <button
          type="button"
          className="button"
          title="Leave out the part at the white line (Delete)"
          disabled={parts.length < 2 || partAt(parts, time) < 0}
          onClick={actions.remove}
        >
          <Trash2 size={16} />
          Remove part
        </button>
        <IconButton label="Undo (Ctrl+Z)" icon={Undo2} onClick={edit.undo} />
        <IconButton label="Redo (Ctrl+Y)" icon={Redo2} onClick={edit.redo} />
        <IconButton
          label="Keep the whole video"
          icon={RotateCcw}
          onClick={isWhole(parts, duration) ? undefined : actions.reset}
        />

        <span className={styles.spacer} />
        <label className={styles.volume}>
          {player.volume > 0 ? <Volume2 size={17} /> : <VolumeX size={17} />}
          <input
            type="range"
            aria-label="Volume"
            min="0"
            max="1"
            step="0.02"
            value={player.volume}
            onChange={(event) => player.setVolume(Number(event.target.value))}
          />
        </label>
        <IconButton label="Zoom out" icon={ZoomOut} onClick={() => zoom(1.6)} />
        <IconButton label="Zoom in" icon={ZoomIn} onClick={() => zoom(1 / 1.6)} />
        <IconButton
          label="Full screen (double-click the video)"
          icon={Maximize}
          onClick={() => toggleFullscreen(player.ref.current)}
        />
      </div>

      <div className={styles.timelines}>
        <Timeline {...timeline} onSeek={seek} onPartsChange={edit.change} />
        {duration > LONG_VIDEO && <Overview {...timeline} />}
      </div>

      <SaveBar
        suggestedTitle={kept.length > 0 ? describeEvents(kept) : video.title}
        parts={parts.length}
        length={lengthOf(parts)}
        onPreview={preview}
        onSave={save}
      />
    </div>
  )
}

interface IconButtonProps {
  label: string
  icon: typeof Undo2
  /** Left out when there is nothing to do. */
  onClick: (() => void) | undefined
}

function IconButton({ label, icon: Icon, onClick }: IconButtonProps) {
  return (
    <button
      type="button"
      className="button plain icon"
      title={label}
      aria-label={label}
      disabled={!onClick}
      onClick={onClick}
    >
      <Icon size={17} />
    </button>
  )
}

function toggleFullscreen(video: HTMLVideoElement | null): void {
  if (document.fullscreenElement) void document.exitFullscreen()
  else void video?.requestFullscreen()
}
