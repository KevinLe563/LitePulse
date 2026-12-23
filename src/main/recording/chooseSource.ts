import { release } from 'node:os'
import type { Settings } from '../../shared/settings.ts'
import { type CaptureSource, captureSize } from '../ffmpeg/capture.ts'
import type { GameWindow } from './runningGame.ts'

const FIRST_WINDOWS_11_BUILD = 22_000

/**
 * Picks between recording the game's window and recording the whole screen.
 *
 * The window is better, because nothing else can get into the video. But Windows 10
 * draws a yellow border around a window that is being recorded, so there the screen
 * comes first. When one way fails, the other gets a turn.
 */
export function chooseSource(
  window: GameWindow,
  settings: Pick<Settings, 'captureMethod' | 'maxHeight'>,
  failures: number,
  windowsVersion = release(),
): CaptureSource {
  let method = settings.captureMethod
  if (method === 'auto') {
    const isWindows11 = Number(windowsVersion.split('.')[2]) >= FIRST_WINDOWS_11_BUILD
    method = isWindows11 === (failures % 2 === 0) ? 'window' : 'screen'
  }
  const { handle, size, screen } = window
  return method === 'window'
    ? { method, handle, capture: captureSize(size, settings.maxHeight) }
    : { method, output: screen.output, screen, capture: captureSize(screen, settings.maxHeight) }
}
