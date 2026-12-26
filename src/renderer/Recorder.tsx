import { Check, Scissors, Square } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { GAME_IDS, GAMES } from '../shared/games.ts'
import type { RecorderStatus } from '../shared/status.ts'
import { formatTime } from './format.ts'
import styles from './Recorder.module.css'
import { call, useAppState } from './state.tsx'

/** Shows what the recorder is doing, with the buttons that make sense at that moment. */
export function Recorder() {
  const { recorder, libraryProblem, highlightsProblem, soundProblems } = useAppState()
  const { computer, microphone } = soundProblems
  const isRecording = recorder.state === 'recording'
  const inRecording = highlightsProblem ?? (computer ?? microphone)?.message
  const problem = libraryProblem ?? recorder.problem ?? (isRecording ? inRecording : undefined)
  return (
    <section className={styles.recorder} aria-label="Recorder">
      {problem && <p className={styles.problem}>{problem}</p>}
      <Status recorder={recorder} />
    </section>
  )
}

function Status({ recorder }: { recorder: RecorderStatus }) {
  const { settings } = useAppState()
  switch (recorder.state) {
    case 'waiting': {
      const games = GAME_IDS.filter((game) => settings.games[game])
      if (games.length === 0) return <Line>No games yet</Line>
      const [first, ...others] = games.filter((game) => settings.games[game]?.record)
      if (!first) return <Line>Recording is off</Line>
      return <Line>Waiting for {others.length > 0 ? 'a game' : GAMES[first].name}</Line>
    }
    case 'starting':
      return <Line isLive>Starting to record</Line>
    case 'saving':
      return <Line isLive>Saving your clips</Line>
    case 'paused':
      return <Line>Paused while you're away</Line>
    case 'stopped':
      return (
        <>
          <Line>Recording stopped</Line>
          <button type="button" className="button" onClick={() => call('resumeRecording')}>
            Start recording
          </button>
        </>
      )
    case 'recording':
      return (
        <div className={styles.recording}>
          <div className={styles.clock}>
            <Clock since={recorder.since} />
            <button
              type="button"
              className="button plain icon"
              title="Stop recording"
              aria-label="Stop recording"
              onClick={() => call('stopRecording')}
            >
              <Square size={14} fill="currentColor" />
            </button>
          </div>
          <dl className={styles.counts}>
            {Object.entries(GAMES[recorder.game].counts).map(([name, kinds]) => (
              <Count
                key={name}
                name={name}
                value={kinds.reduce((sum, kind) => sum + (recorder.events[kind] ?? 0), 0)}
              />
            ))}
            <Count name="Clips" value={recorder.clips} />
          </dl>
          <ClipButton seconds={settings.clipHotkeySeconds} />
        </div>
      )
  }
}

/** How long the button shows that it worked, in milliseconds. */
const CLIPPED_FOR = 2500

/** Clips what just happened, and shows at once that it worked, also for the hotkey. */
function ClipButton({ seconds }: { seconds: number }) {
  const [clipped, setClipped] = useState<{ seconds: number }>()
  useEffect(() => window.litepulse.on('clipped', (seconds) => setClipped({ seconds })), [])
  useEffect(() => {
    const timer = clipped && setTimeout(() => setClipped(undefined), CLIPPED_FOR)
    return () => clearTimeout(timer)
  }, [clipped])
  return (
    <button
      type="button"
      className={`button ${styles.clip}`}
      data-done={clipped !== undefined}
      onClick={() => call('clipNow')}
    >
      {clipped ? <Check size={15} strokeWidth={3} /> : <Scissors size={15} />}
      {clipped ? `Clipped ${clipped.seconds}s` : `Clip last ${seconds}s`}
    </button>
  )
}

/** One line of text after a dot, which is red while something is going on. */
function Line({ isLive = false, children }: { isLive?: boolean; children: ReactNode }) {
  return (
    <p className={styles.line} data-live={isLive}>
      <span>{children}</span>
    </p>
  )
}

function Count({ name, value }: { name: string; value: number }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd className="number">{value}</dd>
    </div>
  )
}

function Clock({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <p className={`${styles.line} number`} data-live="true">
      {formatTime((now - since) / 1000)}
    </p>
  )
}
