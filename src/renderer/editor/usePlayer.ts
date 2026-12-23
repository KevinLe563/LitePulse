import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import { useVideoFile } from '../components/useVideoFile.ts'
import { type Parts, playOn } from './parts.ts'

const VOLUME_KEY = 'volume'

export type Player = ReturnType<typeof usePlayer>

/**
 * Plays a video from the library, and follows it closely enough to move a playhead smoothly.
 * Once it plays one of the parts, it plays only the parts, just like the clip will be.
 */
export function usePlayer(videoId: string, parts: Parts) {
  const ref = useRef<HTMLVideoElement>(null)
  useVideoFile(ref, videoId)
  const [time, setTime] = useState(0)
  /** The same as `time`, but always up to date. */
  const position = useRef(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [volume, setVolume] = useState(() => Number(localStorage.getItem(VOLUME_KEY) ?? 1))
  const [speed, setSpeed] = useState(1)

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

  const seek = useCallback((to: number) => {
    if (!ref.current) return
    ref.current.currentTime = to
    position.current = to
    setTime(to)
  }, [])

  const follow = useEffectEvent(() => {
    const video = ref.current
    if (!video) return
    const next = playOn(parts, position.current, video.currentTime)
    if (next === 'on') {
      position.current = video.currentTime
      setTime(video.currentTime)
    } else if (next === 'stop') {
      video.pause()
      seek(parts[parts.length - 1].end)
    } else {
      seek(next.jumpTo)
    }
  })
  useEffect(() => {
    if (!isPlaying) return
    let frame = requestAnimationFrame(function onFrame() {
      follow()
      frame = requestAnimationFrame(onFrame)
    })
    return () => cancelAnimationFrame(frame)
  }, [isPlaying])

  useEffect(() => {
    if (ref.current) ref.current.volume = volume
    localStorage.setItem(VOLUME_KEY, `${volume}`)
  }, [volume])
  useEffect(() => {
    if (ref.current) ref.current.playbackRate = speed
  }, [speed])

  const play = () => {
    const isAtEnd = Math.abs(position.current - parts[parts.length - 1].end) < 0.05
    if (isAtEnd) seek(parts[0].start)
    void ref.current?.play()
  }
  const toggle = () => (ref.current?.paused ? play() : ref.current?.pause())

  return { ref, time, isPlaying, volume, setVolume, speed, setSpeed, seek, play, toggle }
}
