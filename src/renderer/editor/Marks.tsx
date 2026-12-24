import { memo } from 'react'
import type { GameEvent } from '../../shared/events.ts'
import type { Segment } from '../../shared/library.ts'
import { EventIcon } from '../components/events.tsx'
import { useSize } from '../components/useSize.ts'
import styles from './Marks.module.css'
import { ICON, type Mark, marksOf } from './marks.ts'
import type { Parts } from './parts.ts'

interface MarksProps {
  events: GameEvent[]
  parts: Parts
  /** The part of the video that is shown, in seconds. */
  range: Segment
}

/** With fewer pixels for a second, the exact time of an event can't be told anyway. */
const MIN_FOR_LINES = 10

/** What happened in the video, as icons on the timeline. */
export const Marks = memo(function Marks({ events, parts, range }: MarksProps) {
  const [ref, { width }] = useSize<HTMLDivElement>()
  const pixelsPerSecond = width / (range.end - range.start)
  const xOf = (time: number) => (time - range.start) * pixelsPerSecond
  const isKept = (mark: Mark) =>
    mark.events.some(({ time }) => parts.some(({ start, end }) => time >= start && time <= end))
  // Something that was already going on when the video began has no start to mark.
  const marked = events.filter(({ time }) => time > 0)
  return (
    <div ref={ref} className={styles.marks} aria-hidden="true">
      {pixelsPerSecond >= MIN_FOR_LINES &&
        marked.map(({ kind, time }) => (
          <i key={`${kind} ${time}`} className={styles.line} style={{ left: xOf(time) }} />
        ))}
      {marksOf(marked, xOf)
        .filter((mark) => mark.x > -mark.width && mark.x < width + ICON)
        .map((mark) => (
          <span
            key={mark.events[0].time}
            className={`${styles.mark} number`}
            data-kept={isKept(mark)}
            style={{ left: mark.x - ICON / 2, width: mark.width }}
          >
            {mark.counts.map(([kind, amount]) => (
              <span key={kind} data-kind={kind}>
                <EventIcon kind={kind} />
                {amount > 1 && amount}
              </span>
            ))}
          </span>
        ))}
    </div>
  )
})
