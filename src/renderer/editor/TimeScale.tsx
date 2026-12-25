import { ZoomIn, ZoomOut } from 'lucide-react'
import { type PointerEvent, type ReactNode, useEffect, useRef } from 'react'
import { useSize } from '../components/useSize.ts'
import { formatTime } from '../format.ts'
import { followPointer } from './followPointer.ts'
import { type Position, usePosition } from './position.ts'
import styles from './TimeScale.module.css'
import { moveView, ticksOf, type View, zoomView } from './view.ts'

/** Turns times into places on the screen, and back. */
export interface Scale {
  /** How far a time is from the left, in CSS. */
  left: (time: number) => string
  /** How wide some seconds are, in CSS. */
  width: (seconds: number) => string
  /** Can be before the start or after the end. */
  timeAt: (clientX: number) => number
}

interface TimeScaleProps {
  duration: number
  /** Where the playhead is. Without one, there is none. */
  position?: Position
  view: View
  onViewChange: (view: View) => void
  onSeek: (time: number) => void
  /** What lies below the times. */
  children: (scale: Scale) => ReactNode
}

/** Time from left to right, which can be zoomed and moved, with a playhead. */
export function TimeScale(props: TimeScaleProps) {
  const { duration, position, view, onViewChange, onSeek, children } = props
  const [ref, { width }] = useSize<HTMLDivElement>()
  const span = view.end - view.start
  const scale: Scale = {
    left: (at) => `${(100 * (at - view.start)) / span}%`,
    width: (seconds) => `${(100 * seconds) / span}%`,
    timeAt: (clientX) => {
      const box = ref.current?.getBoundingClientRect()
      return view.start + (box ? (clientX - box.left) / box.width : 0) * span
    },
  }

  const scrub = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return
    const seek = (x: number) => onSeek(Math.max(0, Math.min(duration, scale.timeAt(x))))
    seek(event.clientX)
    followPointer(event, seek)
  }

  // React can't keep the page from scrolling along, so this listens to the wheel itself.
  const onWheel = useRef<(event: WheelEvent) => void>(undefined)
  onWheel.current = (event) => {
    event.preventDefault()
    const sideways = event.shiftKey ? event.deltaY : event.deltaX
    const at = scale.timeAt(event.clientX)
    if (sideways) onViewChange(moveView(view, view.start + (sideways / width) * span, duration))
    else onViewChange(zoomView(view, at, 1.0015 ** event.deltaY, duration))
  }
  useEffect(() => {
    const element = ref.current
    const listener = (event: WheelEvent) => onWheel.current?.(event)
    element?.addEventListener('wheel', listener, { passive: false })
    return () => element?.removeEventListener('wheel', listener)
  }, [ref])

  const zoom = (factor: number) => {
    const time = position?.get()
    const middle = time !== undefined && isIn(view, time) ? time : view.start + span / 2
    onViewChange(zoomView(view, middle, factor, duration))
  }

  return (
    <div className={styles.timeline}>
      <div ref={ref} className={styles.scale} data-testid="timeline" onPointerDown={scrub}>
        <Ruler view={view} width={width} />
        {children(scale)}
        {position && <Playhead position={position} view={view} width={width} />}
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

const isIn = ({ start, end }: View, time: number) => time >= start && time <= end

function Playhead({ position, view, width }: { position: Position; view: View; width: number }) {
  // In whole pixels of the screen, so that it only moves when somebody can see it.
  const x = usePosition(position, (time) => {
    if (!isIn(view, time)) return undefined
    const left = ((time - view.start) / (view.end - view.start)) * width
    return Math.round(left * devicePixelRatio) / devicePixelRatio
  })
  if (x === undefined) return null
  return <div className={styles.playhead} style={{ transform: `translateX(${x}px)` }} />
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
}: Pick<TimeScaleProps, 'duration' | 'view' | 'onViewChange'> & { width: number }) {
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
