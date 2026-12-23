import { release } from 'node:os'
import type { Settings } from '../../shared/settings.ts'
import { type CaptureSource, captureSize } from '../ffmpeg/capture.ts'
import type { GameWindow } from './runningGame.ts'

/** The first builds that show a window without a border, and more than 60 times a second. */
const WINDOWS_11 = 22_000
const WINDOWS_11_24H2 = 26_100

/**
 * Picks between recording the game's window and recording the whole screen.
 *
 * The window is better, because nothing else can get into the video. But Windows 10
 * draws a yellow border around a window that is being recorded, and older versions of
 * Windows 11 are too slow for 120 frames per second. There the screen comes first.
 * When one way fails, the other gets a turn.
 */
export function chooseSource(
  window: GameWindow,
  settings: Pick<Settings, 'captureMethod' | 'maxHeight' | 'fps'>,
  failures: number,
  windowsVersion = release(),
): CaptureSource {
  let method = settings.captureMethod
  if (method === 'auto') {
    const build = Number(windowsVersion.split('.')[2])
    const isWindowBest = build >= (settings.fps > 60 ? WINDOWS_11_24H2 : WINDOWS_11)
    method = isWindowBest === (failures % 2 === 0) ? 'window' : 'screen'
  }
  const { handle, size, screen } = window
  return method === 'window'
    ? { method, handle, capture: captureSize(size, settings.maxHeight) }
    : { method, output: screen.output, screen, capture: captureSize(screen, settings.maxHeight) }
}
