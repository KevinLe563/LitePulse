import koffi from 'koffi'
import { now } from '../clock.ts'
import { AUDIO_CHANNELS, AUDIO_RATE } from '../ffmpeg/capture.ts'
import type { SoundDevice } from '../recording/computerSound.ts'
import { type AudioApi, CAPTURE_CLIENT, CONVERT, pcmFormat, SHARED } from './audioApi.ts'
import { ask } from './objects.ts'

const FORMAT = pcmFormat(AUDIO_CHANNELS, AUDIO_RATE)

/** Hear what is played, instead of playing something. */
const LISTEN = 0x2_0000
/** Let an event tell when there is new sound. */
const WITH_EVENT = 0x4_0000
/** How much sound Windows keeps while the app is too busy to take it. In units of 100 ns. */
const BUFFER = 5 * 10_000_000

const IS_SILENT = 0x2
const HAS_NO_TIME = 0x4

/** Hears what an audio client is for, and takes care of the client from then on. */
export function listen(audio: AudioApi, client: unknown, event?: unknown): SoundDevice {
  using objects = new DisposableStack()
  const keep = (object: unknown) => objects.adopt(object, audio.release)
  keep(client)
  const flags = LISTEN + CONVERT + (event ? WITH_EVENT : 0)
  audio.initialize(client, SHARED, flags, BUFFER, 0, FORMAT, null)
  if (event) audio.setEvent(client, event)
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
