import { readFileSync } from 'node:fs'
import koffi from 'koffi'
import sound from '../../../resources/clip.wav?asset'

/** Go on right away, stay quiet if it doesn't work, and take the sound from memory. */
const FLAGS = 0x1 + 0x2 + 0x4

/** Creates a function that plays the sound for a new clip, even while no window is open. */
export function createChime(): () => void {
  const winmm = koffi.load('winmm.dll')
  const play = winmm.func(
    'int __stdcall PlaySoundW(const void *sound, void *module, uint32_t flags)',
  )
  const file = readFileSync(sound)
  // Windows goes on reading from here while the app does something else.
  const memory = koffi.alloc('uint8_t', file.length)
  koffi.encode(memory, 'uint8_t', file, file.length)
  return () => play(memory, null, FLAGS)
}
