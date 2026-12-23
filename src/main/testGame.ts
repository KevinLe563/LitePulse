import { existsSync, readFileSync } from 'node:fs'
import type { CaptureSource } from './ffmpeg/capture.ts'
import type { RunningGame } from './recording/runningGame.ts'

const SIZE = { width: 1280, height: 720 }

/**
 * Stands in for a game, to try the app without one. The "game" is open for as long
 * as a text file exists, and it shows the video whose path is in that file.
 */
export function createTestGame(file: string) {
  const readVideo = () => (existsSync(file) ? readFileSync(file, 'utf8').trim() : '')
  const screen = { x: 0, y: 0, ...SIZE, output: 0 }
  const window = { handle: 1, isMinimized: false, size: SIZE, screen }
  return {
    findGame: (): RunningGame | undefined =>
      readVideo() ? { game: 'valorant', processId: 1, window } : undefined,
    chooseSource: (): CaptureSource => ({
      method: 'input',
      args: ['-re', '-i', readVideo()],
      capture: SIZE,
    }),
  }
}
