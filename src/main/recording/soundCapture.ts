import type { Settings } from '../../shared/settings.ts'
import { openSoundWindow } from '../pages.ts'
import type { SoundSource } from './recorder.ts'

/**
 * Listens to what the computer plays, and to the microphone if the player wants that.
 * Returns undefined when the player wants neither.
 */
export function createSoundSource(
  { recordSound, recordMicrophone }: Settings,
  onProblem: (message: string, details: unknown) => void,
): SoundSource | undefined {
  const sources = [...(recordSound ? ['game'] : []), ...(recordMicrophone ? ['microphone'] : [])]
  if (sources.length === 0) return undefined

  return (onSound) => {
    const window = openSoundWindow(sources)
    const { session, ipc } = window.webContents
    session.setPermissionRequestHandler((_contents, permission, allow) => {
      allow(permission === 'media' || permission === 'display-capture')
    })
    // The window offers itself as the picture, which is not used.
    session.setDisplayMediaRequestHandler(({ frame }, share) => {
      share(frame ? { video: frame, audio: 'loopback' } : {})
    })
    ipc.on('sound', (_event, pcm: ArrayBuffer) => onSound(Buffer.from(pcm)))
    ipc.on('problem', (_event, message: string, details: string) => onProblem(message, details))
    window.webContents.on('render-process-gone', (_event, { reason }) => {
      onProblem('LitePulse stopped recording the sound.', reason)
    })
    return () => window.destroy()
  }
}
