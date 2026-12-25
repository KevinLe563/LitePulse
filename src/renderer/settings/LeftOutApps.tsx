import { useEffect, useState } from 'react'
import type { SoundApp } from '../../shared/soundApps.ts'
import { useAppState, useUpdateSettings } from '../state.tsx'
import { Row, Toggle, Toggles } from './fields.tsx'

/** How often to look for apps that have just been opened, in milliseconds. */
const LOOK_INTERVAL = 2000

/** Lets the player keep the sound of some apps out of recordings. */
export function LeftOutApps() {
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
  const toggle = (id: string, isLeftOut: boolean) => {
    const others = leftOutApps.filter((other) => other !== id)
    update({ leftOutApps: isLeftOut ? [...others, id] : others })
  }
  return (
    <Row
      title="Leave out"
      hint={
        apps.length > 0 ? "Apps you don't want to hear" : 'Apps show up here once they play sound'
      }
    >
      {apps.length > 0 && (
        <Toggles>
          {apps.map(({ id, name }) => (
            <Toggle
              key={id}
              name={name}
              value={leftOutApps.includes(id)}
              onChange={(isLeftOut) => toggle(id, isLeftOut)}
            />
          ))}
        </Toggles>
      )}
    </Row>
  )
}
