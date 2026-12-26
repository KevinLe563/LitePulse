import { ArrowLeft } from 'lucide-react'
import { planClips, SWITCHES } from '../../shared/clips.ts'
import { GAMES, type GameId } from '../../shared/games.ts'
import type { AutoClipRules, GameSettings as Settings } from '../../shared/settings.ts'
import { confirm } from '../components/confirm.tsx'
import { GameIcon } from '../components/GameIcon.tsx'
import { count } from '../format.ts'
import { call, useAppState, useUpdateSettings } from '../state.tsx'
import { Group, NumberField, Row, SwitchRow, Toggle, Toggles } from './fields.tsx'
import styles from './GameSettings.module.css'

interface GameSettingsProps {
  game: GameId
  settings: Settings
  onClose: () => void
}

/** What to record of a game, and what to clip. */
export function GameSettings({ game, settings, onClose }: GameSettingsProps) {
  const { settings: all, hasWideScreen } = useAppState()
  const { games } = all
  const update = useUpdateSettings()
  const { name, detects, hint, hasHeadshots, notice } = GAMES[game]
  const rules = settings.autoClip
  const events = EVENTS.filter(({ rule }) => SWITCHES[rule].some((kind) => detects.includes(kind)))
  const set = (changes: Partial<Settings>) =>
    update({ games: { ...games, [game]: { ...settings, ...changes } } })
  const setRules = (changes: Partial<AutoClipRules>) => set({ autoClip: { ...rules, ...changes } })
  const remove = async () => {
    const isSure = await confirm({
      title: `Remove ${name}?`,
      text: "LitePulse won't record it anymore. Your videos stay.",
      action: 'Remove',
    })
    if (!isSure) return
    onClose()
    await call('removeGame', game)
  }

  return (
    <>
      <header className={styles.header}>
        <button
          type="button"
          className="button plain icon"
          aria-label="Back to all games"
          title="All games"
          onClick={onClose}
        >
          <ArrowLeft size={17} />
        </button>
        <GameIcon game={game} />
        <h2>{name}</h2>
      </header>
      {hint && <p className={styles.hint}>{hint}</p>}
      <Group title="Recording">
        <SwitchRow
          title="Record automatically"
          hint={`Starts and stops with ${name}`}
          value={settings.record}
          onChange={(record) => set({ record })}
        />
        <SwitchRow
          title="Keep full recordings"
          hint="Turn off to only keep clips"
          value={settings.keepRecording}
          onChange={(keepRecording) => set({ keepRecording })}
        />
        <SwitchRow
          title="Pause while you're away"
          hint="Leaves out the time when you're not playing. Turn off to record everything."
          value={settings.pauseWhenIdle}
          onChange={(pauseWhenIdle) => set({ pauseWhenIdle })}
        />
        {(hasWideScreen || settings.cropSides) && (
          <SwitchRow
            title="Remove black bars"
            hint={`If ${name} has black bars on the left and right of your screen, this keeps them out of your videos`}
            value={settings.cropSides}
            onChange={(cropSides) => set({ cropSides })}
          />
        )}
      </Group>
      <Group title="Auto-clips">
        <SwitchRow
          title="Clip automatically"
          hint={<Forecast game={game} rules={rules} />}
          value={rules.enabled}
          onChange={(enabled) => setRules({ enabled })}
        />
        {rules.enabled && events.length > 1 && (
          <Row title="Make clips of">
            <Toggles>
              {events.map(({ rule, label }) => (
                <Toggle
                  key={rule}
                  name={label}
                  value={rules[rule]}
                  onChange={(value) => setRules({ [rule]: value })}
                />
              ))}
            </Toggles>
          </Row>
        )}
        {rules.enabled && rules.kills && detects.includes('kill') && (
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
            {hasHeadshots && (
              <SwitchRow
                title="Headshots only"
                value={rules.headshotsOnly}
                onChange={(headshotsOnly) => setRules({ headshotsOnly })}
              />
            )}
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
          {!isTrainer(game) && (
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
          )}
        </Group>
      )}
      <Group>
        <Row title={`Remove ${name}`} hint="Your videos stay">
          <button type="button" className="button" onClick={remove}>
            Remove
          </button>
        </Row>
      </Group>
      <p className={styles.notice}>{notice}</p>
    </>
  )
}

const EVENTS = [
  { rule: 'kills', label: 'Kills' },
  { rule: 'deaths', label: 'Deaths' },
  { rule: 'assists', label: 'Assists' },
  { rule: 'matchEnds', label: 'End of the match' },
  { rule: 'roundsWon', label: 'Rounds won' },
  { rule: 'roundsLost', label: 'Rounds lost' },
  { rule: 'tasks', label: 'Tasks' },
] as const

/** Whether each run of a task becomes a clip of its own. */
const isTrainer = (game: GameId) => GAMES[game].detects.includes('task')

/** Tries the rules on the last recording, to show what they would do. */
function Forecast({ game, rules }: { game: GameId; rules: AutoClipRules }) {
  const { videos } = useAppState()
  const last = videos.find((video) => video.kind === 'recording' && video.game === game)
  if (!last || !rules.enabled) {
    return isTrainer(game) ? 'Saves each task as a clip' : 'Saves your best moments for you'
  }
  const clips = planClips(last.events, rules).length
  return `Your last recording would get ${count(clips, 'clip')}`
}
