import { memo } from 'react'
import type { GameEvent } from '../../shared/events.ts'
import type { Song } from '../../shared/montage.ts'
import { useSize } from '../components/useSize.ts'
import type { View } from '../editor/view.ts'
import styles from './Beats.module.css'

/** Ticks are never closer together than this, in pixels. */
const ROOM = 7
/** A kill is on a beat if it is this close to it, in seconds. */
const CLOSE = 0.02

interface BeatsProps {
  song: Song
  /** When it begins, in seconds of the montage. */
  start: number
  /** The part of the montage that is shown. */
  view: View
  /** What happens in the montage. */
  events: GameEvent[]
}

/** The beats of a song, and the kills that are on one. */
export const Beats = memo(function Beats({ song, start, view, events }: BeatsProps) {
  const [ref, { width, height }] = useSize<SVGSVGElement>()
  const { beats, drop } = song
  const pixels = width / (view.end - view.start)
  const place = (beat: number) => (beat + start - view.start) * pixels
  const isShown = (beat: number) => place(beat) >= 0 && place(beat) <= width

  const distance = (((beats.at(-1) ?? 0) - beats[0]) / (beats.length - 1)) * pixels
  let step = 1
  while (distance * step < ROOM && step < 64) step *= 2
  // Counted from the drop, so that it always has a tick.
  const anchor = drop === undefined ? 0 : beats.indexOf(drop)
  const lengthOf = (index: number) =>
    index === anchor && drop !== undefined ? 14 : (index - anchor) % (4 * step) === 0 ? 8 : 5
  const ticks = beats.map((beat, index) => {
    if ((index - anchor) % step !== 0 || !isShown(beat)) return ''
    return `M${place(beat).toFixed(1)} 0v${lengthOf(index)}`
  })
  const kills = beats.filter((beat) => {
    if (!isShown(beat)) return false
    return events.some(({ kind, time }) => {
      return kind === 'kill' && Math.abs(time - start - beat) < CLOSE
    })
  })
  return (
    <svg ref={ref} className={styles.beats} aria-hidden="true">
      <path className={styles.ticks} d={ticks.join('')} />
      <path
        className={styles.kills}
        data-testid="kills-on-beats"
        data-amount={kills.length}
        d={kills.map((beat) => `M${place(beat).toFixed(1)} 0v${height}`).join('')}
      />
    </svg>
  )
})
