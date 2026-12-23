import { bytesPerHour } from '../../shared/quality.ts'
import { GIGABYTE, planCleanup, storageRules, totalSize } from '../../shared/storage.ts'
import { confirm } from '../components/confirm.tsx'
import { count, formatSize } from '../format.ts'
import { call, useAppState, useUpdateSettings } from '../state.tsx'
import { Group, NumberField, Row, SwitchRow } from './fields.tsx'
import styles from './StorageSettings.module.css'

export function StorageSettings() {
  const { settings, videos, recorder } = useAppState()
  const update = useUpdateSettings()
  const { storageCapGB, recordingsFirst, libraryFolder } = settings
  const hours = (storageCapGB * GIGABYTE) / bytesPerHour(settings)

  /** A lower cap can delete videos right away, so the player gets to see how many. */
  const changeCap = async (cap: number) => {
    const change = { storageCapGB: cap }
    const goners = planCleanup(videos, storageRules({ ...settings, ...change }))
    const isSure =
      goners.length === 0 ||
      (await confirm({
        title: `Delete ${count(goners.length, 'video')}?`,
        text: `Your oldest videos will be deleted to free up ${formatSize(totalSize(goners))}. Starred ones are safe.`,
        action: 'Delete',
      }))
    if (isSure) await update(change)
  }

  return (
    <Group>
      <Row
        title="Storage limit"
        hint={`About ${count(Math.round(hours), 'hour')} of gameplay. When it's full, your oldest unstarred videos are deleted.`}
      >
        <NumberField
          label="Storage limit"
          unit="GB"
          value={storageCapGB}
          min={1}
          max={20_000}
          onChange={changeCap}
        />
      </Row>
      <SwitchRow
        title="Delete recordings first"
        hint="Clips are only deleted once there are no recordings left"
        value={recordingsFirst}
        onChange={(value) => update({ recordingsFirst: value })}
      />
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
    </Group>
  )
}
