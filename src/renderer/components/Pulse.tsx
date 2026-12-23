import { memo } from 'react'
import type { GameEvent } from '../../shared/events.ts'
import type { Segment } from '../../shared/library.ts'
import styles from './Pulse.module.css'
import { useSize } from './useSize.ts'

/** Half the width of a spike, in pixels. */
const HALF = 5
/** Kills that follow each other within this many seconds make higher and higher spikes. */
const STREAK_GAP = 15

interface PulseProps {
  events: GameEvent[]
  /** The part of the video to draw, in seconds. */
  range: Segment
}

/**
 * The heartbeat of a match: a line that spikes up at every kill and down at every
 * death. A dot marks a headshot, and a diamond marks a clip asked for by the player.
 */
export const Pulse = memo(function Pulse({ events, range }: PulseProps) {
  const [ref, { width, height }] = useSize<SVGSVGElement>()
  const middle = height / 2
  const reach = middle - 4
  const x = (time: number) => ((time - range.start) / (range.end - range.start)) * width

  let streak = 0
  let lastKill = Number.NEGATIVE_INFINITY
  const marks = events.map((event) => {
    if (event.kind === 'kill') {
      streak = event.time - lastKill <= STREAK_GAP ? streak + 1 : 1
      lastKill = event.time
    }
    return { ...event, x: x(event.time), y: middle - reach * heightOf(event, streak) }
  })

  return (
    <svg ref={ref} className={styles.pulse} aria-hidden="true">
      <path className={styles.line} d={`M0 ${middle}H${width}`} />
      {marks
        .filter((mark) => mark.x >= -HALF && mark.x <= width + HALF)
        .map(({ kind, headshot, time, x, y }) =>
          kind === 'bookmark' ? (
            <path
              key={`${kind}${time}`}
              className={styles.bookmark}
              d={`M${x} ${middle - 5}l5 5l-5 5l-5 -5z`}
            />
          ) : (
            <g key={`${kind}${time}`} className={styles[kind]}>
              <path d={`M${x - HALF} ${middle}L${x} ${y}L${x + HALF} ${middle}`} />
              {headshot && <circle cx={x} cy={y} r="2.5" />}
            </g>
          ),
        )}
    </svg>
  )
})

/** From -1 for the deepest dip to 1 for the highest spike. */
function heightOf({ kind }: GameEvent, streak: number): number {
  if (kind === 'kill') return Math.min(1, 0.4 + 0.2 * streak)
  if (kind === 'death') return -0.75
  return 0.3
}
