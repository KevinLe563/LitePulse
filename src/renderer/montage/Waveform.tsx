import { memo } from 'react'
import { LOUDNESS_RATE, type Song } from '../../shared/montage.ts'
import { useSize } from '../components/useSize.ts'
import type { View } from '../editor/view.ts'
import styles from './Waveform.module.css'

/** In pixels, from one bar to the next. */
const BAR = 3

interface WaveformProps {
  song: Song
  /** When it begins, in seconds of the montage. */
  start: number
  /** The part of the montage that is shown. */
  view: View
}

/** How loud a song is, as bars next to each other. */
export const Waveform = memo(function Waveform({ song, start, view }: WaveformProps) {
  const [ref, { width, height }] = useSize<SVGSVGElement>()
  const secondsPerBar = ((view.end - view.start) / width) * BAR
  const amount = width > 0 ? Math.ceil(width / BAR) : 0
  const bars = Array.from({ length: amount }, (_, i) => {
    const time = view.start + i * secondsPerBar - start
    if (time < 0 || time >= song.duration) return ''
    const from = Math.floor(time * LOUDNESS_RATE)
    const to = Math.max(from + 1, Math.floor((time + secondsPerBar) * LOUDNESS_RATE))
    const loudest = song.loudness.subarray(from, to).reduce((most, v) => Math.max(most, v), 0)
    const length = Math.max(1, (loudest / 255) * height)
    return `M${i * BAR + 1} ${(height - length) / 2}v${length}`
  })
  return (
    <svg ref={ref} className={styles.waveform} aria-hidden="true">
      <path d={bars.join('')} />
    </svg>
  )
})
