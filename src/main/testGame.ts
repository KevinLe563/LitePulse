import { existsSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { GameId } from '../shared/games.ts'
import type { CaptureSource } from './ffmpeg/capture.ts'
import type { RunningGame } from './recording/runningGame.ts'

const SIZE = { width: 1280, height: 720 }

/**
 * Stands in for a game, to try the app without one. The "game" is open for as long as a
 * text file exists. The first line in it is the path of the video that the game shows, and
 * the second one can be the ID of a game other than VALORANT. With "idle" as the third one, the
 * player is away. The folder of the file is also the one of the game.
 */
export function createTestGame(file: string) {
  const read = () => {
    const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
    const [video, game = 'valorant', idle] = text.trim().split(/\r?\n/)
    return { video, game: game as GameId, isIdle: idle === 'idle' }
  }
  const screen = { x: 0, y: 0, ...SIZE, output: 0 }
  const window = { handle: 1, isMinimized: false, isActive: true, size: SIZE, screen }
  return {
    findGames: (): RunningGame[] => {
      const { video, game } = read()
      return video ? [{ game, processId: 1, window }] : []
    },
    idleTime: () => (read().isIdle ? 1000 : 0),
    idleAfter: 3,
    findFolder: () => dirname(file),
    chooseSource: (): CaptureSource => ({
      method: 'input',
      args: ['-re', '-i', read().video],
      capture: SIZE,
    }),
  }
}
