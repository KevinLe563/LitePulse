import { memo } from 'react'
import type { GameEvent } from '../../shared/events.ts'
import type { Segment } from '../../shared/library.ts'
import { EventIcon, TaskEndIcon } from '../components/events.tsx'
import { useSize } from '../components/useSize.ts'
import styles from './Marks.module.css'
import type { Parts } from './parts.ts'

interface MarksProps {
  events: GameEvent[]
  parts: Parts
  duration: number
  /** The part of the video that is shown, in seconds. */
  range: Segment
}

/** In pixels. */
const ICON = 20

/**
 * What happened in the video, as icons on the timeline. Each one is where its event was, and
 * lies on top of earlier ones that are close.
 */
export const Marks = memo(function Marks({ events, parts, duration, range }: MarksProps) {
  const [ref, { width }] = useSize<HTMLDivElement>()
  const xOf = (time: number) => ((time - range.start) / (range.end - range.start)) * width
  const isVisible = (x: number) => x > -ICON && x < width + ICON
  const isKept = (time: number) => parts.some(({ start, end }) => time >= start && time <= end)
  const marks = events.flatMap(({ kind, time, end = duration }) => [
    { kind, time, icon: <EventIcon kind={kind} size={ICON} /> },
    ...(kind === 'task' ? [{ kind, time: end, icon: <TaskEndIcon size={ICON} /> }] : []),
  ])
  return (
    <div ref={ref} className={styles.marks} aria-hidden="true">
      {marks.map(
        ({ kind, time, icon }, index) =>
          // What goes on for longer than the video has no start or no end to mark.
          time > 0 &&
          time < duration &&
          isVisible(xOf(time)) && (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: Two events can be alike.
              key={index}
              className={styles.mark}
              data-kind={kind}
              data-kept={isKept(time)}
              style={{ left: xOf(time) }}
            >
              {icon}
            </span>
          ),
      )}
    </div>
  )
})
