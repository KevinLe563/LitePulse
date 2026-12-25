import { AudioLines, Gamepad2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { SoundApp } from '../../shared/soundApps.ts'
import { ProgramIcon } from '../components/ProgramIcon.tsx'
import { useAppState, useUpdateSettings } from '../state.tsx'
import { Group, Row, SwitchRow } from './fields.tsx'

/** How often to look for apps that have just been opened, in milliseconds. */
const LOOK_INTERVAL = 2000

/** The game and the apps that play sound. Each of them can be kept out of recordings. */
export function SoundSources() {
  const { recordGameSound, leftOutApps } = useAppState().settings
  const update = useUpdateSettings()
  const [apps, setApps] = useState<SoundApp[]>()
  useEffect(() => {
    const look = () => window.litepulse.call('listSoundApps').then(setApps, () => {})
    look()
    const timer = setInterval(look, LOOK_INTERVAL)
    return () => clearInterval(timer)
  }, [])

  if (!apps) return null
  const change = (id: string, isHeard: boolean) => {
    const others = leftOutApps.filter((other) => other !== id)
    update({ leftOutApps: isHeard ? others : [...others, id] })
  }
  return (
    <Group title="Audio sources">
      <SwitchRow
        icon={<ProgramIcon drawn={Gamepad2} />}
        title="Game"
        value={recordGameSound}
        onChange={(recordGameSound) => update({ recordGameSound })}
      />
      {apps.map(({ id, name }) => (
        <SwitchRow
          key={id}
          icon={
            <ProgramIcon
              address={`media://app-icon/${encodeURIComponent(id)}`}
              drawn={AudioLines}
            />
          }
          title={name}
          value={!leftOutApps.includes(id)}
          onChange={(isHeard) => change(id, isHeard)}
        />
      ))}
      {apps.length === 0 && (
        <Row title="Other apps" hint="They show up here once they play sound">
          {null}
        </Row>
      )}
    </Group>
  )
}
