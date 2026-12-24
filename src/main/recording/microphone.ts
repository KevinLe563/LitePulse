import type { SoundProblem } from '../../shared/status.ts'
import { log } from '../log.ts'
import { openMicrophoneWindow } from '../pages.ts'
import type { OnSound } from './recorder.ts'

/** How long to wait before the hidden window is opened again after a crash. */
const RESTART_DELAY = 1000

/**
 * Listens to the microphone, and returns a function to stop that. A web page does the work,
 * because then Windows asks the player for permission by itself.
 *
 * @param onProblem Called when the microphone can't be heard, and without a problem when it
 *   can be heard again.
 */
export function listenToMicrophone(
  onSound: OnSound,
  onProblem: (problem?: SoundProblem) => void,
): () => void {
  const window = openMicrophoneWindow()
  const { session, ipc } = window.webContents
  session.setPermissionRequestHandler((_contents, permission, allow) => {
    allow(permission === 'media')
  })
  ipc.on('sound', (_event, pcm: ArrayBuffer, heardAt: number) => {
    onProblem()
    onSound('microphone', new Int16Array(pcm), heardAt)
  })
  ipc.on('problem', (_event, details: string) => {
    log(`Can't record the microphone: ${details}`)
    onProblem(describe(details))
  })
  window.webContents.on('render-process-gone', (_event, { reason }) => {
    log(`The microphone's window crashed: ${reason}`)
    setTimeout(() => !window.isDestroyed() && window.webContents.reload(), RESTART_DELAY)
  })
  return () => window.destroy()
}

/** Turns the name of the error into something that the player can act on. */
function describe(details: string): SoundProblem {
  const isBlocked = details.startsWith('NotAllowedError')
  if (isBlocked) return { message: 'Windows is blocking your microphone', isBlocked }
  const isMissing = details.startsWith('NotFoundError')
  return { message: isMissing ? 'No microphone found' : "Can't use your microphone", isBlocked }
}
