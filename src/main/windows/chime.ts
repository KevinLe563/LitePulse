import { readFileSync } from 'node:fs'
import koffi from 'koffi'
import file from '../../../resources/clip.wav?asset'
import {
  ANY_CONTEXT,
  AUDIO_CLIENT,
  type AudioApi,
  CONVERT,
  FOR_GAMES,
  OUTPUT,
  pcmFormat,
  RENDER_CLIENT,
  SHARED,
} from './audioApi.ts'
import { ask } from './objects.ts'

/** Creates a function that plays the sound for a new clip, so that it is heard almost at once. */
export function createChime(audio: AudioApi): () => void {
  const wav = readFileSync(file)
  const format = pcmFormat(wav.readUInt16LE(22), wav.readUInt32LE(24))
  const samples = wav.subarray(44)
  const length = samples.length / format.nBlockAlign
  const seconds = length / format.nSamplesPerSec

  return () => {
    using objects = new DisposableStack()
    const keep = (object: unknown) => objects.adopt(object, audio.release)

    const list = keep(audio.createDeviceList())
    const device = keep(ask(audio.getDefaultDevice, list, OUTPUT, FOR_GAMES))
    const client = keep(ask(audio.activate, device, AUDIO_CLIENT, ANY_CONTEXT, null))
    audio.initialize(client, SHARED, CONVERT, Math.ceil(1e7 * seconds), 0, format, null)
    const player = keep(ask(audio.getService, client, RENDER_CLIENT))
    koffi.encode(ask(audio.getRoom, player, length), 'uint8_t', samples, samples.length)
    audio.handOver(player, length, 0)
    audio.start(client)
    // It stops as soon as nobody needs these objects any more.
    const kept = objects.move()
    setTimeout(() => kept.dispose(), 1000 * (seconds + 1))
  }
}
