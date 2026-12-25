import { useEffect, useRef, useState } from 'react'
import { useVideoFile } from '../components/useVideoFile.ts'

/** Resting the mouse on a clip for this long plays it. In milliseconds. */
const DELAY = 350

/** Tells when a clip should be played, and what to put on the element that the mouse rests on. */
export function usePreview() {
  const [isPlaying, setIsPlaying] = useState(false)
  const timer = useRef<number>(undefined)
  const onMouseEnter = () => {
    timer.current = window.setTimeout(() => setIsPlaying(true), DELAY)
  }
  const onMouseLeave = () => {
    clearTimeout(timer.current)
    setIsPlaying(false)
  }
  // The mouse doesn't leave when the player switches to a game, which needs the computer more.
  useEffect(() => {
    if (!isPlaying) return
    const stop = () => setIsPlaying(false)
    window.addEventListener('blur', stop)
    return () => window.removeEventListener('blur', stop)
  }, [isPlaying])
  return [isPlaying, { onMouseEnter, onMouseLeave }] as const
}

/** Plays a clip without sound, on top of its thumbnail. */
export function Preview({ id }: { id: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  useVideoFile(ref, id)
  return <video ref={ref} autoPlay loop muted disablePictureInPicture />
}
