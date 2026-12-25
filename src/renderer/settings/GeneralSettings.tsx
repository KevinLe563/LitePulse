import { Select } from '../components/Select.tsx'
import { call, useAppState, useUpdateSettings } from '../state.tsx'
import { Group, Row, SwitchRow } from './fields.tsx'

export function GeneralSettings() {
  const { settings, isFromStore } = useAppState()
  const update = useUpdateSettings()
  return (
    <Group>
      <SwitchRow
        title="Start with Windows"
        hint="Runs in the background until you play"
        value={settings.startWithWindows}
        onChange={(startWithWindows) => update({ startWithWindows })}
      />
      {!isFromStore && (
        <SwitchRow
          title="Update automatically"
          hint="Only while no game is running"
          value={settings.autoUpdate}
          onChange={(autoUpdate) => update({ autoUpdate })}
        />
      )}
      <SwitchRow
        title="In-game overlay"
        hint="Shows briefly when recording starts and when you clip"
        value={settings.showOverlay}
        onChange={(showOverlay) => update({ showOverlay })}
      />
      <Row title="Discord file limit" hint="Clips you copy for Discord are shrunk to fit">
        <Select
          label="Discord file limit"
          value={settings.discordLimitMB}
          options={[
            { value: 10, name: '10 MB' },
            { value: 20, name: '20 MB (free)' },
            { value: 50, name: '50 MB (Nitro Basic)' },
            { value: 1000, name: '1 GB (Nitro)' },
          ]}
          onChange={(discordLimitMB) => update({ discordLimitMB })}
        />
      </Row>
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
