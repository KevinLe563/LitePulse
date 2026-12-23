import type { ReactNode } from 'react'
import { planClips } from '../../shared/clips.ts'
import { GAME_IDS, GAMES, type GameId } from '../../shared/games.ts'
import type { AutoClipRules, GameSettings } from '../../shared/settings.ts'
import { count } from '../format.ts'
import { useAppState, useUpdateSettings } from '../state.tsx'
import styles from './AutoClipSettings.module.css'
import { CheckBox, NumberField, Row, Section, Switch } from './fields.tsx'

/** What to record and clip, for each game. */
export function AutoClipSettings() {
  return GAME_IDS.map((game) => <GameRules key={game} game={game} />)
}

function GameRules({ game }: { game: GameId }) {
  const { settings } = useAppState()
  const update = useUpdateSettings()
  const { name } = GAMES[game]
  const own = settings.games[game]
  const rules = own.autoClip
  const set = (changes: Partial<GameSettings>) =>
    update({ games: { ...settings.games, [game]: { ...own, ...changes } } })
  const setRules = (changes: Partial<AutoClipRules>) => set({ autoClip: { ...rules, ...changes } })

  /** A number in the middle of a sentence. */
  const number = (key: NumberKey) => (
    <NumberField
      label={NUMBERS[key].label}
      min={NUMBERS[key].min}
      max={NUMBERS[key].max}
      value={rules[key]}
      onChange={(value) => setRules({ [key]: value })}
    />
  )

  return (
    <Section title={name}>
      <Row title={`Record ${name}`} hint="From the moment the game opens until it closes.">
        <Switch
          label={`Record ${name}`}
          value={own.record}
          onChange={(record) => set({ record })}
        />
      </Row>
      <Row title="Keep the full recording" hint="Turn this off to keep only the clips.">
        <Switch
          label="Keep the full recording"
          value={own.keepRecording}
          onChange={(keepRecording) => set({ keepRecording })}
        />
      </Row>
      <Row title="Make clips by itself" hint={<Forecast game={game} />}>
        <Switch
          label="Make clips by itself"
          value={rules.enabled}
          onChange={(enabled) => setRules({ enabled })}
        />
      </Row>
      {rules.enabled && (
        <div className={styles.rules}>
          <Rule label="Kills" value={rules.kills} onChange={(kills) => setRules({ kills })}>
            <strong>Kills,</strong> when I get at least {number('minKills')} in a row, no more than{' '}
            {number('streakGap')} seconds apart
          </Rule>
          {rules.kills && (
            <div className={styles.sub}>
              <Rule
                label="Headshots only"
                value={rules.headshotsOnly}
                onChange={(headshotsOnly) => setRules({ headshotsOnly })}
              >
                Only count headshots
              </Rule>
            </div>
          )}
          <Rule label="Deaths" value={rules.deaths} onChange={(deaths) => setRules({ deaths })}>
            <strong>Deaths,</strong> every one of them
          </Rule>
          <Rule label="Assists" value={rules.assists} onChange={(assists) => setRules({ assists })}>
            <strong>Assists,</strong> in modes with teams
          </Rule>
          <p>
            A clip starts {number('secondsBefore')} seconds before it happens and ends{' '}
            {number('secondsAfter')} seconds after.
          </p>
          <p>
            Moments that overlap share one clip, as long as it stays under {number('maxLength')}{' '}
            seconds.
          </p>
        </div>
      )}
    </Section>
  )
}

const NUMBERS = {
  minKills: { label: 'Kills in a row', min: 1, max: 5 },
  streakGap: { label: 'Seconds between two kills', min: 3, max: 60 },
  secondsBefore: { label: 'Seconds before', min: 2, max: 60 },
  secondsAfter: { label: 'Seconds after', min: 1, max: 60 },
  maxLength: { label: 'Longest clip in seconds', min: 15, max: 300 },
} satisfies Partial<Record<keyof AutoClipRules, unknown>>

type NumberKey = keyof typeof NUMBERS

interface RuleProps {
  label: string
  value: boolean
  onChange: (value: boolean) => void
  children: ReactNode
}

function Rule({ label, value, onChange, children }: RuleProps) {
  return (
    <div className={styles.rule} data-on={value}>
      <CheckBox label={label} value={value} onChange={onChange} />
      <p>{children}</p>
    </div>
  )
}

/** Tries the rules on the last recording, to show what they would do. */
function Forecast({ game }: { game: GameId }) {
  const { videos, settings } = useAppState()
  const last = videos.find((video) => video.kind === 'recording' && video.game === game)
  if (!last) return 'Pick the moments that are worth a clip.'
  const clips = planClips(last.events, settings.games[game].autoClip).length
  return `With these rules, your last recording would give ${count(clips, 'clip')}.`
}
