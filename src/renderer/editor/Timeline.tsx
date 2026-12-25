import type { PointerEvent } from 'react'
import type { GameEvent } from '../../shared/events.ts'
import type { Segment } from '../../shared/library.ts'
import { followPointer } from './followPointer.ts'
import { Marks } from './Marks.tsx'
import { moveEdge, type Parts } from './parts.ts'
import type { Position } from './position.ts'
import styles from './Timeline.module.css'
import { type Scale, TimeScale } from './TimeScale.tsx'
import type { View } from './view.ts'

interface TimelineProps {
  duration: number
  events: GameEvent[]
  parts: Parts
  position: Position
  view: View
  onViewChange: (view: View) => void
  onSeek: (time: number) => void
  /** `isDone` is false for as long as an edge is being dragged. */
  onPartsChange: (parts: Parts, isDone: boolean) => void
}

/** The video from left to right, or a part of it when zoomed in. What is cut out is paler. */
export function Timeline(props: TimelineProps) {
  const { duration, events, parts, position, view, onViewChange, onSeek, onPartsChange } = props
  const dragEdge = (
    { timeAt }: Scale,
    event: PointerEvent<HTMLElement>,
    index: number,
    edge: keyof Segment,
  ) => {
    const offset = timeAt(event.clientX) - parts[index][edge]
    followPointer(event, (x, isDone) => {
      const moved = moveEdge(parts, index, edge, timeAt(x) - offset, duration)
      onPartsChange(moved, isDone)
      onSeek(moved[index][edge])
    })
  }

  return (
    <TimeScale {...{ duration, position, view, onViewChange, onSeek }}>
      {(scale) => (
        <div className={styles.track}>
          {parts.map(({ start, end }, index) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: A part has no other identity.
              key={index}
              className={styles.part}
              style={{ left: scale.left(start), width: scale.width(end - start) }}
            >
              <span
                className={styles.edge}
                title="Drag to trim"
                onPointerDown={(event) => dragEdge(scale, event, index, 'start')}
              />
              <span
                className={styles.edge}
                title="Drag to trim"
                onPointerDown={(event) => dragEdge(scale, event, index, 'end')}
              />
            </div>
          ))}
          <Marks events={events} parts={parts} duration={duration} range={view} />
        </div>
      )}
    </TimeScale>
  )
}
