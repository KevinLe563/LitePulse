import { ZoomIn, ZoomOut } from 'lucide-react'
import { type PointerEvent, useEffect, useRef } from 'react'
import type { GameEvent } from '../../shared/events.ts'
import type { Segment } from '../../shared/library.ts'
import { useSize } from '../components/useSize.ts'
import { formatTime } from '../format.ts'
import { followPointer } from './followPointer.ts'
import { Marks } from './Marks.tsx'
import { moveEdge, type Parts } from './parts.ts'
import styles from './Timeline.module.css'
import { moveView, ticksOf, type View, zoomView } from './view.ts'

interface TimelineProps {
  duration: number
  events: GameEvent[]
  parts: Parts
  time: number
  view: View
  onViewChange: (view: View) => void
  onSeek: (time: number) => void
  /** `isDone` is false for as long as an edge is being dragged. */
  onPartsChange: (parts: Parts, isDone: boolean) => void
}

/** The video from left to right, or a part of it when zoomed in. What is cut out is paler. */
export function Timeline(props: TimelineProps) {
  const { duration, events, parts, time, view, onViewChange, onSeek, onPartsChange } = props
  const [ref, { width }] = useSize<HTMLDivElement>()
  const span = view.end - view.start
  const left = (at: number) => `${(100 * (at - view.start)) / span}%`
  const isVisible = (at: number) => at >= view.start && at <= view.end
  const timeAt = (clientX: number) => {
    const box = ref.current?.getBoundingClientRect()
    const position = box ? (clientX - box.left) / box.width : 0
    return Math.max(0, Math.min(duration, view.start + position * span))
  }

  const scrub = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return
    onSeek(timeAt(event.clientX))
    followPointer(event, (x) => onSeek(timeAt(x)))
  }
  const dragEdge = (event: PointerEvent<HTMLElement>, index: number, edge: keyof Segment) => {
    const offset = timeAt(event.clientX) - parts[index][edge]
    followPointer(event, (x, isDone) => {
      const moved = moveEdge(parts, index, edge, timeAt(x) - offset, duration)
      onPartsChange(moved, isDone)
      onSeek(moved[index][edge])
    })
  }

  // React can't keep the page from scrolling along, so this listens to the wheel itself.
  const onWheel = useRef<(event: WheelEvent) => void>(undefined)
  onWheel.current = (event) => {
    event.preventDefault()
    const sideways = event.shiftKey ? event.deltaY : event.deltaX
    if (sideways) onViewChange(moveView(view, view.start + (sideways / width) * span, duration))
    else onViewChange(zoomView(view, timeAt(event.clientX), 1.0015 ** event.deltaY, duration))
  }
  useEffect(() => {
    const element = ref.current
    const listener = (event: WheelEvent) => onWheel.current?.(event)
    element?.addEventListener('wheel', listener, { passive: false })
    return () => element?.removeEventListener('wheel', listener)
  }, [ref])

  const zoom = (factor: number) => {
    const middle = isVisible(time) ? time : view.start + span / 2
    onViewChange(zoomView(view, middle, factor, duration))
  }

  return (
    <div className={styles.timeline}>
      <div ref={ref} className={styles.scale} data-testid="timeline" onPointerDown={scrub}>
        <Ruler view={view} width={width} />
        <div className={styles.track}>
          {parts.map(({ start, end }, index) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: A part has no other identity.
              key={index}
              className={styles.part}
              style={{ left: left(start), width: `${(100 * (end - start)) / span}%` }}
            >
              <span
                className={styles.edge}
                title="Drag to trim"
                onPointerDown={(event) => dragEdge(event, index, 'start')}
              />
              <span
                className={styles.edge}
                title="Drag to trim"
                onPointerDown={(event) => dragEdge(event, index, 'end')}
              />
            </div>
          ))}
          <Marks events={events} parts={parts} range={view} />
        </div>
        {isVisible(time) && <div className={styles.playhead} style={{ left: left(time) }} />}
      </div>
      <div className={styles.zoom}>
        <button type="button" title="Zoom out" aria-label="Zoom out" onClick={() => zoom(1.6)}>
          <ZoomOut size={15} />
        </button>
        <button type="button" title="Zoom in" aria-label="Zoom in" onClick={() => zoom(1 / 1.6)}>
          <ZoomIn size={15} />
        </button>
      </div>
      {span < duration && <Scrollbar {...{ width, duration, view, onViewChange }} />}
    </div>
  )
}

/** How tall the lines at the written times are, and the ones in between. */
const LONG_LINE = 14
const SHORT_LINE = 6

/** Times above the timeline, with lines that stand on it. */
function Ruler({ view, width }: { view: View; width: number }) {
  const span = view.end - view.start
  const { labels, lines } = ticksOf(view, width)
  // Lines on whole pixels all look equally sharp.
  const xOf = (time: number) => Math.round(((time - view.start) / span) * width)
  const draw = (times: number[], height: number) =>
    times.map((time) => `M${xOf(time) + 0.5} ${LONG_LINE}v${-height}`).join('')

  return (
    <div className={styles.ruler}>
      <svg height={LONG_LINE} aria-hidden="true">
        <path d={draw(lines, SHORT_LINE)} />
        <path d={draw(labels, LONG_LINE)} />
      </svg>
      {labels.map((time) => (
        <span key={time} className="number" style={{ left: xOf(time) }}>
          {formatTime(time, span < 12)}
        </span>
      ))}
    </div>
  )
}

/** In pixels, so that there is always something to grab. */
const MIN_THUMB = 32

/** Shows which part of the video is in the timeline. */
function Scrollbar({
  width,
  duration,
  view,
  onViewChange,
}: Pick<TimelineProps, 'duration' | 'view' | 'onViewChange'> & { width: number }) {
  const span = view.end - view.start
  const thumb = Math.max(MIN_THUMB, (width * span) / duration)
  const secondsPerPixel = (duration - span) / (width - thumb)
  const left = view.start / secondsPerPixel

  const pan = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - box.left
    // A click next to the thumb brings the middle of it there.
    const offset = x >= left && x <= left + thumb ? x - left : thumb / 2
    const move = (clientX: number) =>
      onViewChange(moveView(view, (clientX - box.left - offset) * secondsPerPixel, duration))
    move(event.clientX)
    followPointer(event, move)
  }

  return (
    <div className={styles.scrollbar} data-testid="scrollbar" onPointerDown={pan}>
      <div style={{ left, width: thumb }} />
    </div>
  )
}
