import { bytesPerHour } from '../../shared/quality.ts'
import type { Settings } from '../../shared/settings.ts'
import { GIGABYTE, planCleanup, storageRules, totalSize } from '../../shared/storage.ts'
import { confirm } from '../components/confirm.tsx'
import { count, formatSize } from '../format.ts'
import { call, useAppState } from '../state.tsx'
import { AutoClipSettings } from './AutoClipSettings.tsx'
import { HotkeyField, NumberField, Row, Section, Select, Switch } from './fields.tsx'
import styles from './SettingsPage.module.css'

export function SettingsPage() {
  const { version, settings } = useAppState()
  return (
    <div className={styles.settings}>
      <h1>Settings</h1>
      <AutoClipSettings />
      <StorageSettings />
      <VideoSettings />
      <Section title="Clip key">
        <ClipKeySettings />
      </Section>
      <Section title="App">
        <Row title="Start with Windows" hint="Waits next to the clock until you open a game.">
          <Switch
            label="Start with Windows"
            value={settings.startWithWindows}
            onChange={(startWithWindows) => call('updateSettings', { startWithWindows })}
          />
        </Row>
        <Row title={`LitePulse ${version}`} hint="The log helps to find out what went wrong.">
          <button type="button" className="button" onClick={() => call('openLog')}>
            Show the log
          </button>
        </Row>
      </Section>
      <p className={styles.legal}>
        LitePulse isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot
        Games or anyone officially involved in producing or managing Riot Games properties. Riot
        Games, and all associated properties are trademarks or registered trademarks of Riot Games,
        Inc.
      </p>
    </div>
  )
}

function StorageSettings() {
  const { settings, videos, recorder } = useAppState()
  const { storageCapGB, recordingsFirst, libraryFolder } = settings
  const hours = (storageCapGB * GIGABYTE) / bytesPerHour(settings)

  /** A lower cap can delete videos right away, so the player gets to see how many. */
  const changeCap = async (cap: number) => {
    const change = { storageCapGB: cap }
    const goners = planCleanup(videos, storageRules({ ...settings, ...change }))
    const amount = count(goners.length, 'video')
    const isSure =
      goners.length === 0 ||
      (await confirm({
        title: `Delete ${amount}?`,
        text: `Your oldest videos have to go to get under ${cap} GB, which frees up ${formatSize(totalSize(goners))}. Starred videos stay.`,
        action: `Delete ${amount}`,
      }))
    if (isSure) await call('updateSettings', change)
  }

  return (
    <Section title="Storage">
      <Row
        title="Most space to use"
        hint={`Fits about ${count(Math.round(hours), 'hour')} of play. When it is full, the oldest videos are deleted to make room. Starred videos are never deleted.`}
      >
        <span className={styles.unit}>
          <NumberField
            label="Most space to use, in gigabytes"
            value={storageCapGB}
            min={1}
            max={20_000}
            onChange={changeCap}
          />
          GB
        </span>
      </Row>
      <Row
        title="Delete recordings before clips"
        hint="Clips only go once there are no full recordings left to delete."
      >
        <Switch
          label="Delete recordings before clips"
          value={recordingsFirst}
          onChange={(value) => call('updateSettings', { recordingsFirst: value })}
        />
      </Row>
      <Row title="Folder" hint={<span className={styles.path}>{libraryFolder}</span>}>
        <button
          type="button"
          className="button"
          disabled={recorder.state !== 'waiting' && recorder.state !== 'stopped'}
          onClick={() => call('chooseFolder')}
        >
          Change
        </button>
      </Row>
    </Section>
  )
}

function VideoSettings() {
  const { settings, encoder } = useAppState()
  const set = (changes: Partial<Settings>) => call('updateSettings', changes)
  return (
    <Section title="Video and sound">
      <Row title="Quality" hint={`Takes about ${formatSize(bytesPerHour(settings))} an hour.`}>
        <Select
          label="Quality"
          value={settings.quality}
          options={[
            ['small', 'Small files'],
            ['balanced', 'Balanced'],
            ['high', 'High'],
          ]}
          onChange={(quality) => set({ quality })}
        />
      </Row>
      <Row title="Resolution" hint="At most. The picture is never enlarged.">
        <Select
          label="Resolution"
          value={settings.maxHeight}
          options={[
            [720, '720p'],
            [1080, '1080p'],
            [1440, '1440p'],
            [2160, '4K'],
          ]}
          onChange={(maxHeight) => set({ maxHeight })}
        />
      </Row>
      <Row title="Frames per second">
        <Select
          label="Frames per second"
          value={settings.fps}
          options={[
            [30, '30'],
            [60, '60'],
            [120, '120'],
          ]}
          onChange={(fps) => set({ fps })}
        />
      </Row>
      <Row
        title="Picture"
        hint="If your recordings are black, try the other one. The whole screen also shows whatever covers the game."
      >
        <Select
          label="Picture"
          value={settings.captureMethod}
          options={[
            ['auto', 'Automatic'],
            ['window', 'Game window'],
            ['screen', 'Whole screen'],
          ]}
          onChange={(captureMethod) => set({ captureMethod })}
        />
      </Row>
      <Row
        title="Computer sound"
        hint="Everything you hear, so also music and friends in voice chat."
      >
        <Switch
          label="Computer sound"
          value={settings.recordSound}
          onChange={(recordSound) => set({ recordSound })}
        />
      </Row>
      <Row title="Your microphone" hint="Mixed in with the sound of the game.">
        <Switch
          label="Your microphone"
          value={settings.recordMicrophone}
          onChange={(recordMicrophone) => set({ recordMicrophone })}
        />
      </Row>
      {encoder && (
        <Row
          title={encoder.isHardware ? `Encoded with ${encoder.name}` : 'Encoded by the processor'}
          hint={
            encoder.isHardware
              ? 'Your graphics card does the work, so games hardly notice.'
              : "Your graphics card can't do this, or its driver is too old. Games may lose some frames while LitePulse records."
          }
        />
      )}
    </Section>
  )
}

function ClipKeySettings() {
  const { settings, isHotkeyTaken } = useAppState()
  return (
    <>
      <Row
        title="Save a clip whenever you want"
        hint={
          isHotkeyTaken
            ? 'Another program already uses this key. Pick a different one.'
            : 'Works while you play. Press Backspace to go without a key.'
        }
      >
        <HotkeyField
          label="Key to save a clip"
          value={settings.clipHotkey}
          onChange={(clipHotkey) => call('updateSettings', { clipHotkey })}
        />
      </Row>
      <Row title="Length" hint="Counted back from the moment you press the key.">
        <span className={styles.unit}>
          <NumberField
            label="Length of the clip, in seconds"
            value={settings.clipHotkeySeconds}
            min={5}
            max={300}
            onChange={(clipHotkeySeconds) => call('updateSettings', { clipHotkeySeconds })}
          />
          seconds
        </span>
      </Row>
      <Row title="Play a sound" hint="So you know that the key worked.">
        <Switch
          label="Play a sound"
          value={settings.playSounds}
          onChange={(playSounds) => call('updateSettings', { playSounds })}
        />
      </Row>
    </>
  )
}
