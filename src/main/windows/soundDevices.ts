import koffi from 'koffi'
import { now } from '../clock.ts'
import { AUDIO_CHANNELS, AUDIO_RATE } from '../ffmpeg/capture.ts'
import type { SoundDevice, SoundDevices } from '../recording/computerSound.ts'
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

/**
 * Listens to speakers and headphones through Windows, which also tells when exactly each
 * piece of sound is played. The game doesn't notice any of this.
 */
export function createSoundDevices(audio: AudioApi): SoundDevices {
  function find(gameProcess: number): string[] {
    using objects = new DisposableStack()
    const keep = (object: unknown) => objects.adopt(object, audio.release)

    const list = keep(audio.createDeviceList())
    const ids = [audio.readId(keep(ask(audio.getDefaultDevice, list, OUTPUT, FOR_GAMES)))]
    const devices = keep(ask(audio.listDevices, list, OUTPUT, CONNECTED))
    for (let i = 0; i < ask<number>(audio.countDevices, devices); i++) {
      const device = keep(ask(audio.getDevice, devices, i))
      const id = audio.readId(device)
      if (ids.includes(id)) continue
      try {
        if (isUsedBy(gameProcess, device)) ids.push(id)
      } catch {
        // It may have been unplugged just now.
      }
    }
    return ids
  }

  /** Goes by the same list as the volume mixer of Windows. */
  function isUsedBy(process: number, device: unknown): boolean {
    using objects = new DisposableStack()
    const keep = (object: unknown) => objects.adopt(object, audio.release)

    const manager = keep(ask(audio.activate, device, SESSION_MANAGER, ANY_CONTEXT, null))
    const sessions = keep(ask(audio.listSessions, manager))
    for (let i = 0; i < ask<number>(audio.countSessions, sessions); i++) {
      const session = keep(ask(audio.query, keep(ask(audio.getSession, sessions, i)), SESSION))
      if (ask(audio.getProcess, session) !== process) continue
      if (ask(audio.getState, session) !== EXPIRED) return true
    }
    return false
  }

  function open(id: string): SoundDevice {
    using objects = new DisposableStack()
    const keep = (object: unknown) => objects.adopt(object, audio.release)

    const device = keep(ask(audio.openDevice, keep(audio.createDeviceList()), id))
    const client = keep(ask(audio.activate, device, AUDIO_CLIENT, ANY_CONTEXT, null))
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

  return { find, open }
}
