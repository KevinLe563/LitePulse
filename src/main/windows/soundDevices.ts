import { release } from 'node:os'
import koffi from 'koffi'
import { now } from '../clock.ts'
import { AUDIO_CHANNELS, AUDIO_RATE } from '../ffmpeg/capture.ts'
import type { SoundDevice, SoundDevices } from '../recording/computerSound.ts'
import { chooseProcesses, listSoundApps, type Process } from '../recording/soundApps.ts'
import { createProcessOpener } from './appSound.ts'
import {
  ANY_CONTEXT,
  AUDIO_CLIENT,
  type AudioApi,
  CAPTURE_CLIENT,
  CONVERT,
  FOR_GAMES,
  OUTPUT,
  pcmFormat,
  SESSION,
  SESSION_MANAGER,
  SHARED,
} from './audioApi.ts'
import { ask } from './objects.ts'

const FORMAT = pcmFormat(AUDIO_CHANNELS, AUDIO_RATE)

const CONNECTED = 0x1
const EXPIRED = 2

/** Hear what is played, instead of playing something. */
const LISTEN = 0x2_0000
/** How much sound Windows keeps while the app is too busy to take it. In units of 100 ns. */
const BUFFER = 5 * 10_000_000

const IS_SILENT = 0x2
const HAS_NO_TIME = 0x4

/** Older versions of Windows can't listen to single apps. */
const FIRST_BUILD_WITH_APPS = 19_041
const PROCESS = 'process '

/**
 * Listens to speakers and headphones through Windows, which also tells when exactly each
 * piece of sound is played. The game doesn't notice any of this.
 *
 * To leave out some apps, it listens to all others one by one instead.
 */
export function createSoundDevices(audio: AudioApi, listProcesses: () => Process[]): SoundDevices {
  const canHearApps = Number(release().split('.')[2]) >= FIRST_BUILD_WITH_APPS
  const openProcess = canHearApps ? createProcessOpener() : undefined

  function find(gameProcess: number, leftOut: string[]): string[] {
    if (!canHearApps || leftOut.length === 0) return findDevices(gameProcess)
    const [processes, playing] = [listProcesses(), findPlaying()]
    const chosen = chooseProcesses({ processes, playing, game: gameProcess, leftOut })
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
    if (openProcess && id.startsWith(PROCESS)) {
      return listen(await openProcess(Number(id.slice(PROCESS.length))))
    }
    using objects = new DisposableStack()
    const keep = (object: unknown) => objects.adopt(object, audio.release)
    const device = keep(ask(audio.openDevice, keep(audio.createDeviceList()), id))
    return listen(ask(audio.activate, device, AUDIO_CLIENT, ANY_CONTEXT, null))
  }

  /** Hears what a client is for, and takes care of the client from then on. */
  function listen(client: unknown): SoundDevice {
    using objects = new DisposableStack()
    const keep = (object: unknown) => objects.adopt(object, audio.release)
    keep(client)
    audio.initialize(client, SHARED, LISTEN + CONVERT, BUFFER, 0, FORMAT, null)
    const sound = keep(ask(audio.getService, client, CAPTURE_CLIENT))
    audio.start(client)
    const kept = objects.move()

    let end = now()
    function* read() {
      while (ask<number>(audio.getNextLength, sound) > 0) {
        const [data, length, flags, time] = [[null], [0], [0], [0]]
        audio.getBuffer(sound, data, length, flags, null, time)
        const samples = AUDIO_CHANNELS * length[0]
        const isSilent = flags[0] & IS_SILENT
        const pcm = isSilent ? new Int16Array(samples) : koffi.decode(data[0], 'int16_t', samples)
        audio.releaseBuffer(sound, length[0])
        const heardAt = flags[0] & HAS_NO_TIME ? end : time[0] / 1e7
        end = heardAt + length[0] / AUDIO_RATE
        yield { pcm, heardAt }
      }
    }
    return { read, close: () => kept.dispose() }
  }

  const listApps = (leftOut: string[]) =>
    canHearApps ? listSoundApps(listProcesses(), findPlaying(), leftOut) : undefined

  return { find, open, listApps }
}
