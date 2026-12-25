import { release } from 'node:os'
import type { Worker } from 'node:worker_threads'
import type { SoundDevice, SoundDevices } from '../recording/computerSound.ts'
import {
  chooseProcesses,
  listSoundApps,
  type Process,
  type SoundChoice,
} from '../recording/soundApps.ts'
import { createAppSound } from './appSoundThread.ts'
import {
  ANY_CONTEXT,
  AUDIO_CLIENT,
  type AudioApi,
  FOR_GAMES,
  OUTPUT,
  SESSION,
  SESSION_MANAGER,
} from './audioApi.ts'
import { listen } from './listen.ts'
import { ask } from './objects.ts'

const CONNECTED = 0x1
const EXPIRED = 2

/** Older versions of Windows can't listen to single apps. */
const FIRST_BUILD_WITH_APPS = 19_041
const PROCESS = 'process '

/**
 * Listens to speakers and headphones through Windows, which also tells when exactly each
 * piece of sound is played. The game doesn't notice any of this.
 *
 * To leave out the game or some apps, it listens to all others one by one instead.
 */
export function createSoundDevices(
  audio: AudioApi,
  listProcesses: () => Process[],
  /** Starts `appSoundWorker.ts`. */
  startWorker: () => Worker,
): SoundDevices {
  const canHearApps = Number(release().split('.')[2]) >= FIRST_BUILD_WITH_APPS
  const openApp = createAppSound(startWorker)

  function find(gameProcess: number, choice: SoundChoice): string[] {
    const hearsAll = choice.hearsGame && choice.leftOut.length === 0
    if (!canHearApps || hearsAll) return findDevices(gameProcess)
    const [processes, playing] = [listProcesses(), findPlaying()]
    const chosen = chooseProcesses({ processes, playing, game: gameProcess, ...choice })
    return chosen.map((id) => `${PROCESS}${id}`)
  }

  function findDevices(gameProcess: number): string[] {
    using objects = new DisposableStack()
    const keep = (object: unknown) => objects.adopt(object, audio.release)

    const list = keep(audio.createDeviceList())
    const ids = [audio.readId(keep(ask(audio.getDefaultDevice, list, OUTPUT, FOR_GAMES)))]
    for (const device of listDevices(keep, list)) {
      const id = audio.readId(device)
      if (!ids.includes(id) && playingOn(device).includes(gameProcess)) ids.push(id)
    }
    return ids
  }

  /** The processes that play sound on any device. */
  function findPlaying(): number[] {
    using objects = new DisposableStack()
    const keep = (object: unknown) => objects.adopt(object, audio.release)

    const devices = listDevices(keep, keep(audio.createDeviceList()))
    return [...new Set(devices.flatMap(playingOn))]
  }

  function listDevices(keep: (object: unknown) => unknown, list: unknown): unknown[] {
    const devices = keep(ask(audio.listDevices, list, OUTPUT, CONNECTED))
    const count = ask<number>(audio.countDevices, devices)
    return Array.from({ length: count }, (_, i) => keep(ask(audio.getDevice, devices, i)))
  }

  function playingOn(device: unknown): number[] {
    try {
      return listSessions(device)
    } catch {
      // It may have been unplugged just now.
      return []
    }
  }

  /** Goes by the same list as the volume mixer of Windows. */
  function listSessions(device: unknown): number[] {
    using objects = new DisposableStack()
    const keep = (object: unknown) => objects.adopt(object, audio.release)

    const manager = keep(ask(audio.activate, device, SESSION_MANAGER, ANY_CONTEXT, null))
    const sessions = keep(ask(audio.listSessions, manager))
    const processes: number[] = []
    for (let i = 0; i < ask<number>(audio.countSessions, sessions); i++) {
      const session = keep(ask(audio.query, keep(ask(audio.getSession, sessions, i)), SESSION))
      if (ask(audio.getState, session) === EXPIRED) continue
      processes.push(ask<number>(audio.getProcess, session))
    }
    return processes
  }

  async function open(id: string): Promise<SoundDevice> {
    if (id.startsWith(PROCESS)) return openApp(Number(id.slice(PROCESS.length)))
    using objects = new DisposableStack()
    const keep = (object: unknown) => objects.adopt(object, audio.release)
    const device = keep(ask(audio.openDevice, keep(audio.createDeviceList()), id))
    return listen(audio, ask(audio.activate, device, AUDIO_CLIENT, ANY_CONTEXT, null))
  }

  const listApps = (leftOut: string[]) =>
    canHearApps ? listSoundApps(listProcesses(), findPlaying(), leftOut) : undefined

  return { find, open, listApps }
}
