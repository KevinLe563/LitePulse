import { Maximize, Minimize, Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { type MouseEvent, type ReactNode, type RefObject, useEffect, useRef, useState } from 'react'
import { Select } from '../components/Select.tsx'
import { formatTime } from '../format.ts'
import styles from './Player.module.css'
import { type Position, usePosition } from './position.ts'

/** The controls hide when the mouse hasn't moved for this long. In milliseconds. */
const IDLE_TIME = 2000

const SPEEDS = [0.25, 0.5, 1, 1.5, 2, 4].map((value) => ({ value, name: `${value}×` }))

/** What the controls show and change. */
export interface Playback {
  position: Position
  isPlaying: boolean
  toggle: () => void
  seek: (time: number) => void
  volume: number
  setVolume: (volume: number) => void
  /** Left out where only one speed makes sense. */
  speed?: number
  setSpeed?: (speed: number) => void
}

interface PlayerProps {
  /** What fills the screen in full screen mode. */
  frame: RefObject<HTMLDivElement | null>
  player: Playback
  duration: number
  /** The video, or several on top of each other. */
  children: ReactNode
}

/**
 * The video, with the controls on top of it. They are the same in full screen mode: the
 * browser would add its own to a video that fills the screen, and then both would react.
 */
export function Player({ frame, player, duration, children }: PlayerProps) {
  const { position, isPlaying, volume, setVolume, speed, setSpeed, seek, toggle } = player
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
    isForVideo.current = isVideo(target) && !isMenuOpen
  }
  const onClick = ({ target }: MouseEvent) => {
    if (isVideo(target) && isForVideo.current) toggle()
  }
  const onDoubleClick = ({ target }: MouseEvent) => {
    if (isVideo(target) && isForVideo.current) toggleFullscreen(frame)
  }
  const toggleSound = () => {
    if (volume > 0) lastVolume.current = volume
    setVolume(volume > 0 ? 0 : lastVolume.current)
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: There are buttons and keys for this.
    // biome-ignore lint/a11y/useKeyWithClickEvents: The same goes for clicks.
    <div
      ref={frame}
      className={styles.player}
      data-idle={isIdle && isPlaying}
      data-empty={duration === 0}
      onMouseDownCapture={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseLeave={() => setIsIdle(true)}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
    >
      {children}
      <div className={styles.controls}>
        {isFullscreen && <PositionSlider position={position} duration={duration} onChange={seek} />}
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
          <CurrentTime position={position} />{' '}
          <span className={styles.duration}>/ {formatTime(duration)}</span>
        </span>
        <span className={styles.spacer} />
        {speed && setSpeed && (
          <Select label="Playback speed" value={speed} options={SPEEDS} onChange={setSpeed} />
        )}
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

interface PositionProps {
  position: Position
}

function CurrentTime({ position }: PositionProps) {
  return usePosition(position, (time) => formatTime(time))
}

function PositionSlider(
  props: PositionProps & { duration: number; onChange: (time: number) => void },
) {
  const { position, duration, onChange } = props
  // Nobody sees smaller steps, even on a large screen.
  const step = Math.max(0.01, duration / 4000)
  const time = usePosition(position, (time) => Math.min(duration, step * Math.round(time / step)))
  return (
    <input
      type="range"
      className={styles.position}
      aria-label="Position"
      min="0"
      max={duration}
      step="0.01"
      value={time}
      style={{ '--filled': `${(100 * time) / duration}%` } as React.CSSProperties}
      onChange={(event) => onChange(Number(event.target.value))}
    />
  )
}

const isVideo = (target: EventTarget) => target instanceof HTMLVideoElement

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
