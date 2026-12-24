import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { FADE, type MontagePart, type Song } from '../../shared/montage.ts'
import { lengthOf } from '../editor/parts.ts'
import { useVolume } from '../editor/useVolume.ts'
import { shotAt, shotsOf } from './shots.ts'

/** Everything that is heard. */
interface Sound {
  clipVolume: number
  musicVolume: number
  song?: Song
  /** When the song begins, in seconds of the montage. */
  songStart: number
}

/** A place in a clip to look at, while the player decides where a part starts or ends. */
export interface Peek {
  videoId: string
  /** In seconds of the clip. */
  time: number
  /** Where the playhead goes, in seconds of the montage. */
  at: number
}

/** Nobody hears it when the song is off by less than this. In seconds. */
const FINE_DRIFT = 0.02
/** When it is off by more than this, it jumps to where it should be. */
const MAX_DRIFT = 0.2
/** In between, it plays up to this much faster or slower. */
const MAX_CORRECTION = 0.03
/** A video never takes longer to start than this, once it has been loaded. */
const MAX_LEAD = 0.3
/** Half as long as a picture stays on most screens. Cuts are as exact as they can be with it. */
const HALF_A_PICTURE = 0.008

/**
 * Plays a montage before it exists. There are two video elements on top of each other: while
 * one plays a clip, the other one gets the next clip ready. The song follows along.
 */
export function useMontagePlayer(parts: MontagePart[], sound: Sound, peek?: Peek) {
  const shots = useMemo(() => shotsOf(parts), [parts])
  const duration = lengthOf(parts)
  const first = useRef<HTMLVideoElement>(null)
  const second = useRef<HTMLVideoElement>(null)
  const music = useRef<HTMLAudioElement>(null)
  /** The one that can be seen, and the one that should be, which can still be loading. */
  const front = useRef(first)
  const active = useRef(first)
  /** Which clip of the montage that is. */
  const index = useRef(0)
  /** The last video that was told to play, for finding out how long that takes. */
  const lastStart = useRef<{ video: HTMLVideoElement; at: number; from: number }>(undefined)
  /** How long that took the last time. The next clip is started this much earlier. */
  const lead = useRef(0.08)
  const [time, setTime] = useState(0)
  /** The same as `time`, but always up to date. */
  const position = useRef(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [volume, setVolume] = useVolume()

  const back = () => (front.current === first ? second : first)
  const setPosition = (to: number) => {
    position.current = to
    setTime(to)
  }

  /** Shows a place in a clip as soon as it has been loaded. Until then, the picture stays. */
  const show = (videoId: string, at: number) => {
    active.current = front.current.current?.dataset.video === videoId ? front.current : back()
    for (const ref of [first, second]) if (ref !== active.current) ref.current?.pause()
    cue(active.current.current, videoId, at)
    reveal()
  }
  const startVideo = (video: HTMLVideoElement | null) => {
    if (!video?.paused) return
    lastStart.current = isReady(video)
      ? { video, at: performance.now(), from: video.currentTime }
      : undefined
    play(video)
  }
  const seek = (to: number) => {
    setPosition(to)
    index.current = shotAt(shots, to)
    const shot = shots[index.current]
    if (!shot) return
    show(shot.videoId, Math.min(shot.end, shot.start + to - shot.at))
    if (isPlaying) startVideo(active.current.current)
  }
  const pause = () => {
    setIsPlaying(false)
    for (const ref of [first, second, music]) ref.current?.pause()
    readPosition()
    // The next clip may already have been playing for a moment.
    reveal()
  }
  /** Asks the video how far it has played. */
  const readPosition = () => {
    const video = active.current.current
    const shot = shots[index.current]
    if (!video || !shot || !isReady(video)) return
    setPosition(shot.at + Math.min(video.currentTime, shot.end) - shot.start)
  }
  const start = () => {
    if (shots.length === 0 || peek) return
    if (position.current > duration - 0.05) seek(0)
    setIsPlaying(true)
    startVideo(active.current.current)
  }

  /** Brings the active video to the front once it has a picture, and gets the next one ready. */
  const reveal = () => {
    const video = active.current.current
    if (!video || video.seeking || video.readyState < video.HAVE_CURRENT_DATA) return
    front.current = active.current
    video.dataset.front = 'true'
    const hidden = back().current
    if (hidden) delete hidden.dataset.front
    const next = shots[index.current + 1]
    if (next) cue(hidden, next.videoId, next.start)
  }

  const refresh = useEffectEvent(() => {
    if (peek || shots.length === 0) pause()
    if (peek) {
      setPosition(peek.at)
      show(peek.videoId, peek.time)
    } else seek(Math.min(position.current, duration))
  })
  // biome-ignore lint/correctness/useExhaustiveDependencies: Runs when clips are moved or trimmed.
  useEffect(() => refresh(), [shots, peek])
  const onReady = useEffectEvent(({ target }: Event) => {
    if (target === active.current.current) reveal()
  })
  useEffect(() => {
    const audio = music.current
    const videos = [first.current, second.current].filter((video) => video !== null)
    for (const video of videos) {
      video.addEventListener('seeked', onReady)
      video.addEventListener('loadeddata', onReady)
    }
    return () => {
      setIsPlaying(false)
      audio?.pause()
      for (const video of videos) {
        video.removeEventListener('seeked', onReady)
        video.removeEventListener('loadeddata', onReady)
        // With a plain `src`, the browser would keep the file open for a while longer.
        video.removeAttribute('src')
        video.load()
        delete video.dataset.video
      }
    }
  }, [])

  const follow = useEffectEvent(() => {
    const video = active.current.current
    const shot = shots[index.current]
    if (!video || !shot) return
    const next = shots[index.current + 1]
    const left = isReady(video) ? shot.end - video.currentTime : Number.POSITIVE_INFINITY
    if (left > HALF_A_PICTURE && !video.ended && !video.error) {
      readPosition()
      followWithMusic(isReady(video))
      measureStart()
      if (next && left < lead.current) startVideo(back().current)
      return
    }
    if (!next) {
      pause()
      setPosition(duration)
      return
    }
    index.current++
    setPosition(next.at)
    video.pause()
    active.current = back()
    if (active.current.current?.paused) {
      cue(active.current.current, next.videoId, next.start)
      startVideo(active.current.current)
    }
    reveal()
  })
  const measureStart = () => {
    if (!lastStart.current) return
    const { video, at, from } = lastStart.current
    const played = video.currentTime - from
    // The first moments can come before a short break.
    if (played < 0.15) return
    lead.current = Math.min(MAX_LEAD, Math.max(0, (performance.now() - at) / 1000 - played))
    lastStart.current = undefined
  }
  const followWithMusic = (isRunning: boolean) => {
    const element = music.current
    const { song, songStart, musicVolume } = sound
    if (!element || !song) return
    const at = position.current - songStart
    if (!isRunning || at < 0 || at >= song.duration) {
      element.pause()
      return
    }
    const drift = element.currentTime - at
    if (element.paused || Math.abs(drift) > MAX_DRIFT) element.currentTime = at
    const correction = Math.min(MAX_CORRECTION, Math.max(-MAX_CORRECTION, drift))
    element.playbackRate = Math.abs(drift) < FINE_DRIFT ? 1 : 1 - correction
    const fade = Math.min(FADE, duration / 2)
    element.volume = volume * musicVolume * Math.min(1, (duration - position.current) / fade)
    if (element.paused) play(element)
  }
  useEffect(() => {
    if (!isPlaying) return
    let frame = requestAnimationFrame(function onFrame() {
      follow()
      frame = requestAnimationFrame(onFrame)
    })
    return () => cancelAnimationFrame(frame)
  }, [isPlaying])

  // Nothing would follow the clips while the window can't be seen.
  const onHide = useEffectEvent(() => document.hidden && pause())
  useEffect(() => {
    const listener = () => onHide()
    document.addEventListener('visibilitychange', listener)
    return () => document.removeEventListener('visibilitychange', listener)
  }, [])

  useEffect(() => {
    for (const { current } of [first, second]) {
      if (current) current.volume = volume * sound.clipVolume
    }
  }, [volume, sound.clipVolume])

  return {
    ...{ first, second, music },
    ...{ time, duration, isPlaying, volume, setVolume, seek },
    pause,
    toggle: () => (isPlaying ? pause() : start()),
  }
}

/** It is no problem when the player pauses before a video or song has started. */
function play(element: HTMLMediaElement): void {
  element.play().catch(() => {})
}

/** Whether a video can play right away. */
function isReady(video: HTMLVideoElement): boolean {
  return !video.seeking && video.readyState > video.HAVE_CURRENT_DATA
}

/** Gets a clip ready to be played from some place on. */
function cue(video: HTMLVideoElement | null, videoId: string, time: number): void {
  if (!video) return
  if (video.dataset.video !== videoId) {
    video.dataset.video = videoId
    video.src = `media://video/${videoId}`
  }
  if (Math.abs(video.currentTime - time) > 0.0005) video.currentTime = time
}
