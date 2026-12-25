import type { Settings } from '../../shared/settings.ts'
import type { SoundInput, SoundProblem } from '../../shared/status.ts'
import { log } from '../log.ts'
import { listenToComputer, type SoundDevices } from './computerSound.ts'
import { listenToMicrophone } from './microphone.ts'
import type { SoundSource } from './recorder.ts'
import type { SoundChoice } from './soundApps.ts'

export interface SoundOptions {
  settings: Pick<Settings, 'recordSound' | 'recordMicrophone'>
  /** Left out where there is no Windows, as in some of the tests. */
  devices?: SoundDevices
  gameProcess: number
  /** What the player wants to hear of the computer at the moment. */
  choice: () => SoundChoice
  /** Called when an input can't be heard, and without a problem when it can be heard again. */
  onProblem: (input: SoundInput, problem?: SoundProblem) => void
}

/** Listens to whatever the player wants to have in the recording. That can also be nothing. */
export function createSoundSource(options: SoundOptions): SoundSource | undefined {
  const { settings, devices, gameProcess, choice, onProblem } = options
  const sources: SoundSource[] = []
  if (settings.recordSound && devices) {
    const problem = { message: "Can't record computer audio", isBlocked: false }
    const report = (hasProblem: boolean) => onProblem('computer', hasProblem ? problem : undefined)
    sources.push((onSound) =>
      listenToComputer({ devices, gameProcess, choice, onSound, onProblem: report, log }),
    )
  }
  if (settings.recordMicrophone) {
    sources.push((onSound) =>
      listenToMicrophone(onSound, (problem) => onProblem('microphone', problem)),
    )
  }
  if (sources.length === 0) return undefined

  return (onSound) => {
    const stops = sources.map((listen) => listen(onSound))
    return () => {
      for (const stop of stops) stop()
    }
  }
}
