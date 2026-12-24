import { Maximize, Minimize, Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { type MouseEvent, type RefObject, useEffect, useRef, useState } from 'react'
import { Select } from '../components/Select.tsx'
import { formatTime } from '../format.ts'
import styles from './Player.module.css'
import type { usePlayer } from './usePlayer.ts'

/** The controls hide when the mouse hasn't moved for this long. In milliseconds. */
const IDLE_TIME = 2000

const SPEEDS = [0.25, 0.5, 1, 1.5, 2, 4].map((value) => ({ value, name: `${value}×` }))

interface PlayerProps {
  /** What fills the screen in full screen mode. */
  frame: RefObject<HTMLDivElement | null>
  player: ReturnType<typeof usePlayer>
  duration: number
}

/**
 * The video, with the controls on top of it. They are the same in full screen mode: the
 * browser would add its own to a video that fills the screen, and then both would react.
 */
export function Player({ frame, player, duration }: PlayerProps) {
  const { ref, time, isPlaying, volume, setVolume, speed, setSpeed, seek, toggle } = player
  const isFullscreen = useIsFullscreen()
  const [isIdle, setIsIdle] = useState(true)
  const timer = useRef<number>(undefined)
  const lastVolume = useRef(1)
  /** Whether the last click, or the first one of a double click, was meant for the video. */
  const isForVideo = useRef(true)
  const onMouseMove = () => {
    setIsIdle(false)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setIsIdle(true), IDLE_TIME)
  }
  const onMouseDown = ({ detail, target, currentTarget }: MouseEvent<HTMLElement>) => {
    if (detail > 1) return
    // The menu lies on top of the video. A click next to it closes it, and does nothing else.
    const isMenuOpen = currentTarget.querySelector('select:open') !== null
    isForVideo.current = target === ref.current && !isMenuOpen
  }
  const toggleSound = () => {
    if (volume > 0) lastVolume.current = volume
    setVolume(volume > 0 ? 0 : lastVolume.current)
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: This only shows the controls.
    <div
      ref={frame}
      className={styles.player}
      data-idle={isIdle && isPlaying}
      onMouseDownCapture={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseLeave={() => setIsIdle(true)}
    >
      {/* biome-ignore lint/a11y/useMediaCaption: Recordings of games have no captions. */}
      <video
        ref={ref}
        preload="auto"
        disablePictureInPicture
        onClick={() => isForVideo.current && toggle()}
        onDoubleClick={() => isForVideo.current && toggleFullscreen(frame)}
      />
      <div className={styles.controls}>
        {isFullscreen && (
          <input
            type="range"
            className={styles.position}
            aria-label="Position"
            min="0"
            max={duration}
            step="0.01"
            value={time}
            style={{ '--filled': `${(100 * time) / duration}%` } as React.CSSProperties}
            onChange={(event) => seek(Number(event.target.value))}
          />
        )}
        <button
          type="button"
          title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          onClick={toggle}
        >
          {isPlaying ? (
            <Pause size={18} fill="currentColor" />
          ) : (
            <Play size={18} fill="currentColor" />
          )}
        </button>
        <span className="number">
          {formatTime(time)} <span className={styles.duration}>/ {formatTime(duration)}</span>
        </span>
        <span className={styles.spacer} />
        <Select label="Playback speed" value={speed} options={SPEEDS} onChange={setSpeed} />
        <button
          type="button"
          title={volume > 0 ? 'Mute' : 'Unmute'}
          aria-label={volume > 0 ? 'Mute' : 'Unmute'}
          onClick={toggleSound}
        >
          {volume > 0 ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
        <input
          type="range"
          aria-label="Volume"
          min="0"
          max="1"
          step="0.02"
          value={volume}
          style={{ '--filled': `${100 * volume}%` } as React.CSSProperties}
          onChange={(event) => setVolume(Number(event.target.value))}
        />
        <button
          type="button"
          title={isFullscreen ? 'Exit full screen (F)' : 'Full screen (F)'}
          aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'}
          onClick={() => toggleFullscreen(frame)}
        >
          {isFullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
        </button>
      </div>
    </div>
  )
}

export function toggleFullscreen(frame: RefObject<HTMLElement | null>): void {
  if (document.fullscreenElement) void document.exitFullscreen()
  else void frame.current?.requestFullscreen()
}

function useIsFullscreen(): boolean {
  const [isFullscreen, setIsFullscreen] = useState(false)
  useEffect(() => {
    const update = () => setIsFullscreen(document.fullscreenElement !== null)
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])
  return isFullscreen
}
