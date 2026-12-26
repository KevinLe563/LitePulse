import { release } from 'node:os'
import type { GameSettings, Settings } from '../../shared/settings.ts'
import { type CaptureSource, captureSize, type Size, sidesOf } from '../ffmpeg/capture.ts'
import type { GameWindow } from './runningGame.ts'

/** The first builds that show a window without a border, and more than 60 times a second. */
const WINDOWS_11 = 22_000
const WINDOWS_11_24H2 = 26_100

export type SourceSettings = Pick<Settings, 'captureMethod' | 'maxHeight' | 'fps'> &
  Pick<GameSettings, 'cropSides'>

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
  settings: SourceSettings,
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
  // The middle of the screen is only that of the game if the game is on all of it.
  const isFull = size.width === screen.width && size.height === screen.height
  const sides = settings.cropSides && (method === 'window' || isFull) ? sidesOf(size) : 0
  const sizes = ({ width, height }: Size) => ({
    whole: captureSize({ width, height }, settings.maxHeight),
    capture: captureSize({ width: width - 2 * sides, height }, settings.maxHeight),
  })
  return method === 'window'
    ? { method, handle, sides, ...sizes(size) }
    : { method, output: screen.output, screen, sides, ...sizes(screen) }
}
