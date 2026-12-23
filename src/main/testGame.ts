import { existsSync } from 'node:fs'
import type { CaptureSource } from './ffmpeg/capture.ts'
import type { RunningGame } from './recording/runningGame.ts'

const SIZE = { width: 1280, height: 720 }

/**
 * Stands in for a game, to try the app on a computer without one. The "game" is open
 * for as long as a video file exists, and that video is what it shows.
 */
export function createTestGame(file: string) {
  const window = { handle: 1, isMinimized: false, size: SIZE, screen: { ...SIZE, output: 0 } }
  return {
    findGame: (): RunningGame | undefined =>
      existsSync(file) ? { game: 'valorant', processId: 1, window } : undefined,
    chooseSource: (): CaptureSource => ({
      method: 'input',
      args: ['-re', '-i', file],
      capture: SIZE,
    }),
  }
}
