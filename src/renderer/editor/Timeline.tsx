import { type PointerEvent, useEffect, useRef } from 'react'
import type { GameEvent } from '../../shared/events.ts'
import type { Segment } from '../../shared/library.ts'
import { Pulse } from '../components/Pulse.tsx'
import { useSize } from '../components/useSize.ts'
import { formatTime } from '../format.ts'
import { followPointer } from './followPointer.ts'
import { moveEdge, type Parts, partAt } from './parts.ts'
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

/** The part of the video that is being edited. What is cut out is shown darker. */
export function Timeline(props: TimelineProps) {
  const { duration, events, parts, time, view, onViewChange, onSeek, onPartsChange } = props
  const [ref, { width }] = useSize<HTMLDivElement>()
  const span = view.end - view.start
  const left = (at: number) => `${(100 * (at - view.start)) / span}%`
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

  const current = partAt(parts, time)
  return (
    <div ref={ref} className={styles.timeline} data-testid="timeline" onPointerDown={scrub}>
      <div className={styles.ruler}>
        {ticksOf(view, width).map((tick) => (
          <span key={tick} className="number" style={{ left: left(tick) }}>
            {formatTime(tick, span < 12)}
          </span>
        ))}
      </div>
      <div className={styles.track}>
        {parts.map(({ start, end }, index) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: A part has no other identity.
            key={index}
            className={styles.part}
            data-current={index === current && parts.length > 1}
            style={{ left: left(start), width: `${(100 * (end - start)) / span}%` }}
          >
            <span
              className={styles.edge}
              title="Drag to change where this part starts"
              onPointerDown={(event) => dragEdge(event, index, 'start')}
            />
            <span
              className={styles.edge}
              title="Drag to change where this part ends"
              onPointerDown={(event) => dragEdge(event, index, 'end')}
            />
          </div>
        ))}
        <div className={styles.pulse}>
          <Pulse events={events} range={view} />
        </div>
      </div>
      <div className={styles.playhead} style={{ left: left(time) }} />
    </div>
  )
}

type OverviewProps = Omit<TimelineProps, 'onSeek' | 'onPartsChange'>

/** The whole video in one line, with a frame around what the timeline shows. */
export function Overview({ duration, events, parts, time, view, onViewChange }: OverviewProps) {
  const percent = (seconds: number) => `${(100 * seconds) / duration}%`
  const pan = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const centre = (clientX: number) => {
      const middle = ((clientX - box.left) / box.width) * duration
      onViewChange(moveView(view, middle - (view.end - view.start) / 2, duration))
    }
    centre(event.clientX)
    followPointer(event, centre)
  }

  return (
    <div className={styles.overview} data-testid="overview" onPointerDown={pan}>
      {parts.map(({ start, end }) => (
        <div
          key={start}
          className={styles.kept}
          style={{ left: percent(start), width: percent(end - start) }}
        />
      ))}
      <Pulse events={events} range={{ start: 0, end: duration }} />
      <div className={styles.position} style={{ left: percent(time) }} />
      <div
        className={styles.view}
        style={{ left: percent(view.start), width: percent(view.end - view.start) }}
      />
    </div>
  )
}
