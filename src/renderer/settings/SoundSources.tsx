import { useEffect, useState } from 'react'
import type { SoundApp } from '../../shared/soundApps.ts'
import { useAppState, useUpdateSettings } from '../state.tsx'
import { Group, Row, SwitchRow } from './fields.tsx'

/** How often to look for apps that have just been opened, in milliseconds. */
const LOOK_INTERVAL = 2000

/** The apps that play sound. The player can keep each of them out of recordings. */
export function SoundSources() {
  const { leftOutApps } = useAppState().settings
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
      <Row title="Game">
        <span className="quiet">Always on</span>
      </Row>
      {apps.map(({ id, name }) => (
        <SwitchRow
          key={id}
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
