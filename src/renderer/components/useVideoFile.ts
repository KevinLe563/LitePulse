import { type RefObject, useEffect } from 'react'

/**
 * Loads a video from the library into a video element, and closes the file when the
 * element goes away. With a plain `src`, the browser keeps it open for a while longer.
 */
export function useVideoFile(ref: RefObject<HTMLVideoElement | null>, id: string): void {
  useEffect(() => {
    const element = ref.current
    if (!element) return
    element.src = `media://video/${id}`
    return () => {
      element.removeAttribute('src')
      element.load()
    }
  }, [ref, id])
}
