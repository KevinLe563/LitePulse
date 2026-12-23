import { memo } from 'react'
import type { GameEvent } from '../../shared/events.ts'
import type { Segment } from '../../shared/library.ts'
import { EventIcon } from '../components/events.tsx'
import { useSize } from '../components/useSize.ts'
import styles from './Marks.module.css'
import { marksOf } from './marks.ts'

interface MarksProps {
  events: GameEvent[]
  /** The part of the video that is shown, in seconds. */
  range: Segment
}

/** What happened in the video, as icons on the timeline. */
export const Marks = memo(function Marks({ events, range }: MarksProps) {
  const [ref, { width }] = useSize<HTMLDivElement>()
  const xOf = (time: number) => ((time - range.start) / (range.end - range.start)) * width
  return (
    <div ref={ref} className={styles.marks} aria-hidden="true">
      {marksOf(events, xOf)
        .filter((mark) => mark.x > -mark.width && mark.x < width + mark.width)
        .map((mark) => (
          <span
            key={mark.events[0].time}
            className={`${styles.mark} number`}
            style={{ left: mark.x, width: mark.width }}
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
