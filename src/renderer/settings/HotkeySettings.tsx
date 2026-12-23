import { useAppState, useUpdateSettings } from '../state.tsx'
import { Group, HotkeyField, NumberField, Row, SwitchRow } from './fields.tsx'

export function HotkeySettings() {
  const { settings, isHotkeyTaken } = useAppState()
  const update = useUpdateSettings()
  return (
    <Group>
      <Row
        title="Clip hotkey"
        hint={
          isHotkeyTaken
            ? 'Another app uses this key. Pick a different one.'
            : 'Works while you play'
        }
      >
        <HotkeyField
          label="Clip hotkey"
          value={settings.clipHotkey}
          onChange={(clipHotkey) => update({ clipHotkey })}
        />
      </Row>
      <Row title="Clip length" hint="Counts back from when you press it">
        <NumberField
          label="Clip length"
          unit="s"
          value={settings.clipHotkeySeconds}
          min={5}
          max={300}
          onChange={(clipHotkeySeconds) => update({ clipHotkeySeconds })}
        />
      </Row>
      <SwitchRow
        title="Play a sound"
        value={settings.playSounds}
        onChange={(playSounds) => update({ playSounds })}
      />
    </Group>
  )
}
