import { useEffect } from 'react'
import type { Position } from './position.ts'
import { moveView, type View } from './view.ts'

interface Pages {
  position: Position
  isPlaying: boolean
  view: View
  onViewChange: (view: View) => void
  duration: number
}

/** Turns the page of a timeline when the playhead reaches its end. */
export function usePageTurning(pages: Pages): void {
  const { position, isPlaying, view, onViewChange, duration } = pages
  useEffect(() => {
    if (!isPlaying) return
    const turn = () => {
      const time = position.get()
      if (time >= view.start && time <= view.end) return
      const next = moveView(view, time - 0.05 * (view.end - view.start), duration)
      // The last page stays, even if the file goes on for a moment.
      if (next.start !== view.start) onViewChange(next)
    }
    turn()
    return position.subscribe(turn)
  }, [position, isPlaying, view, onViewChange, duration])
}
