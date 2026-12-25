import { app } from 'electron'
import koffi from 'koffi'
import { GAMES } from '../../shared/games.ts'
import { appIdOf } from '../../shared/soundApps.ts'
import type { Process } from '../recording/soundApps.ts'

/** Resolves to a picture in the PNG format, or to nothing if the app has never been open. */
export type ReadAppIcon = (id: string) => Promise<Buffer | undefined>

const ONLY_BASICS = 0x1000
/** The longest path that Windows allows. */
const PATH_LENGTH = 32_768

/** Reads the icons of apps that play sound. They are kept for when the app is closed. */
export function createAppIcons(listProcesses: () => Process[]): ReadAppIcon {
  const findProgram = loadProgramFinder()
  const icons = new Map<string, Buffer>()
  // Anti-cheat software watches for programs that open the process of a game.
  const games = Object.values(GAMES).map((game) => appIdOf(game.process))

  return async (id) => {
    const known = icons.get(id)
    if (known || games.includes(id)) return known
    for (const { name, processId } of listProcesses()) {
      if (appIdOf(name) !== id) continue
      const program = findProgram(processId)
      if (!program) continue
      const image = await app.getFileIcon(program)
      if (image.isEmpty()) continue
      const icon = image.toPNG()
      icons.set(id, icon)
      return icon
    }
    return undefined
  }
}

/** Creates a function that finds the file of a program that is running. */
function loadProgramFinder(): (processId: number) => string | undefined {
  const kernel32 = koffi.load('kernel32.dll')
  const openProcess = kernel32.func(
    'intptr_t __stdcall OpenProcess(uint32_t access, bool inherit, uint32_t processId)',
  )
  const readPath = kernel32.func(
    'bool __stdcall QueryFullProcessImageNameW(intptr_t process, uint32_t flags, _Out_ void *path, _Inout_ uint32_t *length)',
  )
  const closeHandle = kernel32.func('bool __stdcall CloseHandle(intptr_t handle)')

  return (processId) => {
    const handle = openProcess(ONLY_BASICS, false, processId)
    if (!handle) return undefined
    try {
      const path = Buffer.alloc(2 * PATH_LENGTH)
      const length = [PATH_LENGTH]
      return readPath(handle, 0, path, length)
        ? path.toString('utf16le', 0, 2 * length[0])
        : undefined
    } finally {
      closeHandle(handle)
    }
  }
}
