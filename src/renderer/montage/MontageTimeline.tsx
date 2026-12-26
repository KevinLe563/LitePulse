import { X } from 'lucide-react'
import { type PointerEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Segment, Video } from '../../shared/library.ts'
import { eventsInParts, type Montage, type MontagePart, type Song } from '../../shared/montage.ts'
import { followPointer } from '../editor/followPointer.ts'
import { Marks } from '../editor/Marks.tsx'
import { lengthOf, moveEdge } from '../editor/parts.ts'
import { type Position, usePosition } from '../editor/position.ts'
import { type Scale, TimeScale } from '../editor/TimeScale.tsx'
import { usePageTurning } from '../editor/usePageTurning.ts'
import { moveView, type View } from '../editor/view.ts'
import { Beats } from './Beats.tsx'
import styles from './MontageTimeline.module.css'
import { movePart, placeFor, placeSong, shotAt, shotsOf } from './shots.ts'
import type { Peek } from './useMontagePlayer.ts'
import { Waveform } from './Waveform.tsx'

interface MontageTimelineProps {
  parts: MontagePart[]
  clips: Map<string, Video>
  music: Montage['music']
  song: Song | undefined
  /** Set once the clips have been matched. */
  pace: Montage['pace']
  position: Position
  isPlaying: boolean
  onSeek: (time: number) => void
  /** Shows what is at the edge of a clip for as long as it is being dragged. */
  onPeek: (peek: Peek | undefined) => void
  /** `isDone` is false for as long as something is being dragged. */
  onPartsChange: (parts: MontagePart[], isDone: boolean) => void
  /** Called when a clip has been moved to another place. */
  onArrange: (parts: MontagePart[]) => void
  onMusicChange: (music: Montage['music'], isDone: boolean) => void
}

/** Pixels that the mouse has to move until that is more than a click. */
const CLICK_ROOM = 4
/** A song snaps to the start of the montage when it is this close, in pixels. */
const SNAP = 8

/** The clips of a montage next to each other, and the song below them. */
export function MontageTimeline(props: MontageTimelineProps) {
  const { parts, clips, music, song, pace, position, isPlaying } = props
  const { onSeek, onPeek, onPartsChange, onArrange, onMusicChange } = props
  const duration = lengthOf(parts)
  const [zoomed, setZoomed] = useState<View>()
  /** The timeline stands still while an edge is being dragged, and grows or shrinks later. */
  const [trim, setTrim] = useState<{ view: View; duration: number; shift: number }>()
  const [move, setMove] = useState<{ index: number; left: number }>()
  const wasMoved = useRef(false)
  const shift = trim?.shift ?? 0
  /** Clips glide to where the music wants them. */
  const [isGliding, setIsGliding] = useState(false)
  const [lastPace, setLastPace] = useState(pace)
  if (pace !== lastPace) {
    setLastPace(pace)
    setIsGliding(true)
  }
  useEffect(() => {
    if (!isGliding) return
    const timer = setTimeout(() => setIsGliding(false), 400)
    return () => clearTimeout(timer)
  }, [isGliding])
  const whole = useMemo(() => ({ start: 0, end: duration }), [duration])
  const view = useMemo(
    () => trim?.view ?? (zoomed ? fitView(zoomed, duration) : whole),
    [trim, zoomed, duration, whole],
  )
  const setView = useCallback(
    (view: View) => setZoomed(view.end - view.start < duration ? view : undefined),
    [duration],
  )
  usePageTurning({ position, isPlaying, view, onViewChange: setView, duration })

  const shots = shotsOf(parts)
  const current = usePosition(position, (time) => shotAt(shots, time))
  const places = useMemo(() => {
    // Everything makes room for the clip that is being moved.
    const order = parts.map((_, index) => index)
    const to = move && placeFor(shotsOf(parts), move.index, move.left)
    const arranged = to === undefined ? order : arrange(order, move?.index ?? 0, to)
    const starts = shotsOf(arranged.map((index) => parts[index]))
    return order.map((index) => starts[arranged.indexOf(index)].at)
  }, [parts, move])
  const events = useMemo(
    () => eventsInParts(parts.map((p) => ({ ...p, events: clips.get(p.videoId)?.events ?? [] }))),
    [parts, clips],
  )

  const dragClip = (event: PointerEvent<HTMLElement>, { timeAt }: Scale, index: number) => {
    const { clientX } = event
    const offset = timeAt(clientX) - shots[index].at
    wasMoved.current = false
    followPointer(event, (x, isDone) => {
      wasMoved.current ||= Math.abs(x - clientX) > CLICK_ROOM
      if (!wasMoved.current) return
      const left = timeAt(x) - offset
      setMove(isDone ? undefined : { index, left })
      const to = placeFor(shots, index, left)
      if (isDone && to !== index) onArrange(movePart(parts, index, to))
    })
  }
  const dragEdge = (
    event: PointerEvent<HTMLElement>,
    { timeAt }: Scale,
    index: number,
    edge: keyof Segment,
  ) => {
    const part = parts[index]
    const clip = clips.get(part.videoId)
    if (!clip) return
    const from = timeAt(event.clientX)
    followPointer(event, (x, isDone) => {
      const [moved] = moveEdge([part], 0, edge, part[edge] + timeAt(x) - from, clip.duration)
      const { start, end } = moved
      // The other side of the clip stays where it is on the screen.
      const shift = edge === 'start' ? start - part.start : 0
      setTrim(isDone ? undefined : { view, duration, shift })
      onPartsChange(parts.with(index, { ...part, start, end }), isDone)
      // The picture at the end of a part is the first one that isn't in it.
      const time = edge === 'start' ? start : end - 0.001
      const at = shots[index].at + time - start
      onPeek(isDone ? undefined : { videoId: part.videoId, time, at })
    })
  }
  const dragSong = (event: PointerEvent<HTMLElement>, { timeAt }: Scale) => {
    if (!music || !song) return
    const { clientX } = event
    const [from, snap] = [timeAt(clientX), timeAt(clientX + SNAP) - timeAt(clientX)]
    wasMoved.current = false
    followPointer(event, (x, isDone) => {
      wasMoved.current ||= Math.abs(x - clientX) > CLICK_ROOM
      if (!wasMoved.current) return
      const start = music.start + timeAt(x) - from
      const snapped = Math.abs(start) < snap ? 0 : start
      onMusicChange(
        { ...music, start: placeSong(snapped, song.duration, duration), isPlaced: true },
        isDone,
      )
    })
  }
  const click = (clientX: number, { timeAt }: Scale) => {
    if (!wasMoved.current) onSeek(Math.max(0, Math.min(duration, timeAt(clientX))))
  }

  return (
    <TimeScale
      duration={trim?.duration ?? duration}
      position={trim || move ? undefined : position}
      view={view}
      onViewChange={setView}
      onSeek={onSeek}
    >
      {(scale) => (
        <>
          <div className={styles.clips} data-moving={move !== undefined} data-gliding={isGliding}>
            {shots.map((shot, index) => {
              const length = shot.end - shot.start
              const isMoving = move?.index === index
              const left = isMoving ? move.left : places[index] + shift
              return (
                // biome-ignore lint/a11y/noStaticElementInteractions: The keys work everywhere.
                // biome-ignore lint/a11y/useKeyWithClickEvents: There are arrow keys for this.
                <div
                  key={shot.videoId}
                  className={styles.clip}
                  data-moving={isMoving}
                  data-current={index === current}
                  title={clips.get(shot.videoId)?.title}
                  style={{ left: scale.left(left), width: scale.width(length) }}
                  onPointerDown={(event) => dragClip(event, scale, index)}
                  onClick={(event) => click(event.clientX, scale)}
                >
                  <img src={`media://picture/${shot.videoId}`} alt="" draggable={false} />
                  <span
                    className={styles.edge}
                    title="Drag to trim"
                    onPointerDown={(event) => dragEdge(event, scale, index, 'start')}
                  />
                  <span
                    className={styles.edge}
                    title="Drag to trim"
                    onPointerDown={(event) => dragEdge(event, scale, index, 'end')}
                  />
                  <button
                    type="button"
                    title="Remove"
                    aria-label={`Remove ${clips.get(shot.videoId)?.title}`}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation()
                      onPartsChange(parts.toSpliced(index, 1), true)
                    }}
                  >
                    <X size={13} />
                  </button>
                </div>
              )
            })}
            {!move && !trim && (
              <Marks events={events} parts={[whole]} duration={whole.end} range={view} />
            )}
          </div>
          {music && (
            <div className={styles.music}>
              {song && (
                // biome-ignore lint/a11y/noStaticElementInteractions: The keys work everywhere.
                // biome-ignore lint/a11y/useKeyWithClickEvents: There are arrow keys for this.
                <div
                  className={styles.song}
                  style={{
                    left: scale.left(music.start + shift),
                    width: scale.width(song.duration),
                  }}
                  onPointerDown={(event) => dragSong(event, scale)}
                  onClick={(event) => click(event.clientX, scale)}
                />
              )}
              {song && <Waveform song={song} start={music.start + shift} view={view} />}
              {song && (
                <Beats
                  song={song}
                  start={music.start + shift}
                  view={view}
                  events={move || trim ? [] : events}
                />
              )}
              <span className={styles.name}>
                {song ? nameOf(music.file) : `Loading ${nameOf(music.file)}…`}
              </span>
              <button
                type="button"
                title="Remove music"
                aria-label="Remove music"
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => onMusicChange(undefined, true)}
              >
                <X size={13} />
              </button>
            </div>
          )}
        </>
      )}
    </TimeScale>
  )
}

/** Keeps a view within the montage after that has become shorter. */
function fitView({ start, end }: View, duration: number): View {
  return moveView({ start: 0, end: Math.min(duration, end - start) }, start, duration)
}

function arrange(order: number[], from: number, to: number): number[] {
  return order.toSpliced(from, 1).toSpliced(to, 0, order[from])
}

/** "My song" for "C:\Music\My song.mp3". */
function nameOf(file: string): string {
  return file.replace(/^.*[\\/]/, '').replace(/\.\w+$/, '')
}
