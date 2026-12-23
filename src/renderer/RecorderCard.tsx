import { Scissors, Square } from 'lucide-react'
import { useEffect, useState } from 'react'
import { GAME_IDS, GAMES } from '../shared/games.ts'
import type { RecorderStatus } from '../shared/status.ts'
import { formatTime } from './format.ts'
import styles from './RecorderCard.module.css'
import { call, useAppState } from './state.tsx'

/** Shows what the recorder is doing, with the buttons that make sense at that moment. */
export function RecorderCard() {
  const { recorder, libraryProblem } = useAppState()
  const problem = libraryProblem ?? recorder.problem
  return (
    <section className={styles.card} aria-label="Recorder">
      <Status recorder={recorder} />
      {problem && <p className={styles.problem}>{problem}</p>}
    </section>
  )
}

function Status({ recorder }: { recorder: RecorderStatus }) {
  const { settings } = useAppState()
  switch (recorder.state) {
    case 'waiting': {
      const games = GAME_IDS.filter((game) => settings.games[game].record)
      if (games.length === 0) return <Text title="Recording is off">Turn it on in Settings.</Text>
      const names = games.map((game) => GAMES[game].name).join(', ')
      return <Text title={`Waiting for ${names}`}>Recording starts when the game opens.</Text>
    }
    case 'starting':
      return <Text title={`${GAMES[recorder.game].name} is open`}>Starting to record…</Text>
    case 'saving':
      return <Text title="Saving">The last clips are being made.</Text>
    case 'stopped':
      return (
        <>
          <Text title="Not recording">{GAMES[recorder.game].name} is open.</Text>
          <button type="button" className="button" onClick={() => call('resumeRecording')}>
            Record this game
          </button>
        </>
      )
    case 'recording':
      return (
        <>
          <p className={styles.live}>
            <span className={styles.dot} />
            <Clock since={recorder.since} />
          </p>
          <dl className={styles.counts}>
            <Count name="Kills" value={recorder.kills} />
            <Count name="Deaths" value={recorder.deaths} />
            <Count name="Clips" value={recorder.clips} />
          </dl>
          <div className={styles.buttons}>
            <button type="button" className="button" onClick={() => call('clipNow')}>
              <Scissors size={16} />
              Clip last {settings.clipHotkeySeconds} s
            </button>
            <button
              type="button"
              className="button icon"
              title="Stop recording"
              aria-label="Stop recording"
              onClick={() => call('stopRecording')}
            >
              <Square size={14} fill="currentColor" />
            </button>
          </div>
        </>
      )
  }
}

function Text({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className={styles.title}>{title}</p>
      <p className="quiet">{children}</p>
    </div>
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
  return <span className="number">{formatTime((now - since) / 1000)}</span>
}
