import { setTimeout as sleep } from 'node:timers/promises'
import koffi from 'koffi'

/** The formats and flags that Windows has numbers for. */
const FILES = 15
const MOVEABLE = 0x2
/** The size of the header that tells how the names of the files are written. */
const HEADER = 20
/** Another program can be using the clipboard for a moment. */
const ATTEMPTS = 10

export type CopyFile = (file: string, window: Buffer) => Promise<void>

/** Creates a function that copies a file the way Explorer does, so it can be pasted anywhere. */
export function createFileCopier(): CopyFile {
  const kernel32 = koffi.load('kernel32.dll')
  const user32 = koffi.load('user32.dll')
  const openClipboard = user32.func('bool __stdcall OpenClipboard(intptr_t window)')
  const emptyClipboard = user32.func('bool __stdcall EmptyClipboard()')
  const setData = user32.func('intptr_t __stdcall SetClipboardData(uint32_t format, intptr_t data)')
  const closeClipboard = user32.func('bool __stdcall CloseClipboard()')
  const allocate = kernel32.func('intptr_t __stdcall GlobalAlloc(uint32_t flags, size_t size)')
  const lock = kernel32.func('void *__stdcall GlobalLock(intptr_t memory)')
  const unlock = kernel32.func('bool __stdcall GlobalUnlock(intptr_t memory)')
  const free = kernel32.func('intptr_t __stdcall GlobalFree(intptr_t memory)')

  return async (file, window) => {
    const header = Buffer.alloc(HEADER)
    header.writeUInt32LE(HEADER, 0)
    // The names are in UTF-16, and an empty one ends the list.
    header.writeUInt32LE(1, 16)
    const data = Buffer.concat([header, Buffer.from(`${file}\0\0`, 'utf16le')])

    for (let attempt = 1; !openClipboard(window.readBigInt64LE()); attempt++) {
      if (attempt === ATTEMPTS) throw new Error('Another program is using the clipboard')
      await sleep(50)
    }
    try {
      emptyClipboard()
      const memory = allocate(MOVEABLE, data.length)
      const place = memory && lock(memory)
      if (!place) throw new Error('There is no memory left')
      koffi.encode(place, 'uint8_t', data, data.length)
      unlock(memory)
      // From here on, the memory belongs to Windows.
      if (!setData(FILES, memory)) {
        free(memory)
        throw new Error("Windows didn't take the file")
      }
    } finally {
      closeClipboard()
    }
  }
}
