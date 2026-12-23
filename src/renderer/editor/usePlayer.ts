import { useCallback, useEffect, useRef, useState } from 'react'
import { useVideoFile } from '../components/useVideoFile.ts'

const VOLUME_KEY = 'volume'

/** Plays a video from the library, and follows it closely enough to move a playhead smoothly. */
export function usePlayer(videoId: string) {
  const ref = useRef<HTMLVideoElement>(null)
  useVideoFile(ref, videoId)
  const [time, setTime] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [volume, setVolume] = useState(() => Number(localStorage.getItem(VOLUME_KEY) ?? 1))

  useEffect(() => {
    const video = ref.current
    if (!video) return
    const update = () => setIsPlaying(!video.paused)
    video.addEventListener('play', update)
    video.addEventListener('pause', update)
    return () => {
      video.removeEventListener('play', update)
      video.removeEventListener('pause', update)
    }
  }, [])

  useEffect(() => {
    if (!isPlaying) return
    let frame: number
    const follow = () => {
      if (ref.current) setTime(ref.current.currentTime)
      frame = requestAnimationFrame(follow)
    }
    follow()
    return () => cancelAnimationFrame(frame)
  }, [isPlaying])

  useEffect(() => {
    if (ref.current) ref.current.volume = volume
    localStorage.setItem(VOLUME_KEY, `${volume}`)
  }, [volume])

  const seek = useCallback((to: number) => {
    if (!ref.current) return
    ref.current.currentTime = to
    setTime(to)
  }, [])
  const play = useCallback(() => void ref.current?.play(), [])
  const pause = useCallback(() => ref.current?.pause(), [])

  return { ref, time, isPlaying, volume, setVolume, seek, play, pause }
}
