import { useEffect } from 'react'
import { moveView, type View } from './view.ts'

interface Pages {
  /** Where the playhead is, for as long as the video is playing. */
  time: number | undefined
  view: View
  onViewChange: (view: View) => void
  duration: number
}

/** Turns the page of a timeline when the playhead reaches its end. */
export function usePageTurning({ time, view, onViewChange, duration }: Pages): void {
  useEffect(() => {
    if (time === undefined || (time >= view.start && time <= view.end)) return
    const next = moveView(view, time - 0.05 * (view.end - view.start), duration)
    // The last page stays, even if the file goes on for a moment.
    if (next.start !== view.start) onViewChange(next)
  }, [time, view, onViewChange, duration])
}
