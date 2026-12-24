import { Select } from '../components/Select.tsx'
import { call, useAppState, useUpdateSettings } from '../state.tsx'
import { Group, Row, SwitchRow } from './fields.tsx'

export function GeneralSettings() {
  const { settings } = useAppState()
  const update = useUpdateSettings()
  return (
    <Group>
      <SwitchRow
        title="Start with Windows"
        hint="Runs in the background until you play"
        value={settings.startWithWindows}
        onChange={(startWithWindows) => update({ startWithWindows })}
      />
      <SwitchRow
        title="Update automatically"
        hint="Only while no game is running"
        value={settings.autoUpdate}
        onChange={(autoUpdate) => update({ autoUpdate })}
      />
      <SwitchRow
        title="In-game overlay"
        hint="Shows briefly when recording starts and when you clip"
        value={settings.showOverlay}
        onChange={(showOverlay) => update({ showOverlay })}
      />
      <Row title="Theme">
        <Select
          label="Theme"
          value={settings.theme}
          options={[
            { value: 'light', name: 'Light' },
            { value: 'dark', name: 'Dark' },
            { value: 'system', name: 'System' },
          ]}
          onChange={(theme) => update({ theme })}
        />
      </Row>
      <Row title="Log" hint="Look here when something doesn't work">
        <button type="button" className="button" onClick={() => call('openLog')}>
          Open
        </button>
      </Row>
    </Group>
  )
}
