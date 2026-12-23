import { planClips } from '../../shared/clips.ts'
import { GAMES, type GameId } from '../../shared/games.ts'
import type { AutoClipRules, GameSettings as Settings } from '../../shared/settings.ts'
import { count } from '../format.ts'
import { useAppState, useUpdateSettings } from '../state.tsx'
import { Group, NumberField, Row, SwitchRow, Toggle } from './fields.tsx'
import styles from './GameSettings.module.css'

/** What to record of a game, and what to clip. */
export function GameSettings({ game }: { game: GameId }) {
  const { settings } = useAppState()
  const update = useUpdateSettings()
  const { name, detects, notice } = GAMES[game]
  const own = settings.games[game]
  const rules = own.autoClip
  const set = (changes: Partial<Settings>) =>
    update({ games: { ...settings.games, [game]: { ...own, ...changes } } })
  const setRules = (changes: Partial<AutoClipRules>) => set({ autoClip: { ...rules, ...changes } })

  return (
    <>
      <Group title="Recording">
        <SwitchRow
          title="Record automatically"
          hint={`Starts and stops with ${name}`}
          value={own.record}
          onChange={(record) => set({ record })}
        />
        <SwitchRow
          title="Keep full recordings"
          hint="Turn off to only keep clips"
          value={own.keepRecording}
          onChange={(keepRecording) => set({ keepRecording })}
        />
      </Group>
      <Group title="Auto-clips">
        <SwitchRow
          title="Clip automatically"
          hint={<Forecast game={game} />}
          value={rules.enabled}
          onChange={(enabled) => setRules({ enabled })}
        />
        {rules.enabled && (
          <Row title="Clip my">
            <div>
              {EVENTS.filter(({ kind }) => detects.includes(kind)).map(({ rule, label }) => (
                <Toggle
                  key={rule}
                  name={label}
                  value={rules[rule]}
                  onChange={(value) => setRules({ [rule]: value })}
                />
              ))}
            </div>
          </Row>
        )}
        {rules.enabled && rules.kills && (
          <>
            <Row title="Kills in a row" hint="How many it takes to get a clip">
              <NumberField
                label="Kills in a row"
                value={rules.minKills}
                min={1}
                max={5}
                onChange={(minKills) => setRules({ minKills })}
              />
            </Row>
            <Row title="Time between kills" hint="Any longer and it's a new streak">
              <NumberField
                label="Time between kills"
                unit="s"
                value={rules.streakGap}
                min={3}
                max={60}
                onChange={(streakGap) => setRules({ streakGap })}
              />
            </Row>
            <SwitchRow
              title="Headshots only"
              value={rules.headshotsOnly}
              onChange={(headshotsOnly) => setRules({ headshotsOnly })}
            />
          </>
        )}
      </Group>
      {rules.enabled && (
        <Group title="Clip length">
          <Row title="Before the action">
            <NumberField
              label="Before the action"
              unit="s"
              value={rules.secondsBefore}
              min={2}
              max={60}
              onChange={(secondsBefore) => setRules({ secondsBefore })}
            />
          </Row>
          <Row title="After the action">
            <NumberField
              label="After the action"
              unit="s"
              value={rules.secondsAfter}
              min={1}
              max={60}
              onChange={(secondsAfter) => setRules({ secondsAfter })}
            />
          </Row>
          <Row title="Longest clip" hint="Back-to-back action is joined up to this length">
            <NumberField
              label="Longest clip"
              unit="s"
              value={rules.maxLength}
              min={15}
              max={300}
              onChange={(maxLength) => setRules({ maxLength })}
            />
          </Row>
        </Group>
      )}
      <p className={styles.notice}>{notice}</p>
    </>
  )
}

const EVENTS = [
  { kind: 'kill', rule: 'kills', label: 'Kills' },
  { kind: 'death', rule: 'deaths', label: 'Deaths' },
  { kind: 'assist', rule: 'assists', label: 'Assists' },
] as const

/** Tries the rules on the last recording, to show what they would do. */
function Forecast({ game }: { game: GameId }) {
  const { videos, settings } = useAppState()
  const { autoClip } = settings.games[game]
  const last = videos.find((video) => video.kind === 'recording' && video.game === game)
  if (!last || !autoClip.enabled) return 'Saves your best moments for you'
  const clips = planClips(last.events, autoClip).length
  return `Your last recording would get ${count(clips, 'clip')}`
}
