import { type ChildProcess, spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import koffi from 'koffi'
import { GAMES, type GameId } from '../../src/shared/games.ts'
import { type MatchRow, makeMatch } from '../support/ffmpeg.ts'

const TITLE = 'Pretend game'

/**
 * A window that LitePulse believes to be a game: a video player with the name of the game's
 * program, which shows a drawn match of VALORANT on the whole screen.
 */
export class PretendGame {
  /** The video that it shows. */
  readonly match: string
  private readonly program: string
  private player: ChildProcess | undefined

  static async create(
    folder: string,
    seconds: number,
    rows: MatchRow[],
    id: GameId = 'valorant',
  ): Promise<PretendGame> {
    const game = new PretendGame(folder, GAMES[id].process)
    await makeMatch(game.match, seconds, rows, 1080)
    await copyFile(join('vendor', 'ffplay', 'ffplay.exe'), game.program)
    return game
  }

  private constructor(folder: string, program: string) {
    this.program = join(folder, program)
    this.match = join(folder, 'match.mp4')
  }

  open(height = 1080): void {
    const place = ['-noborder', '-alwaysontop', '-left', '0', '-top', '0']
    const size = ['-x', '1920', '-y', `${height}`]
    const args = ['-loglevel', 'error', '-window_title', TITLE, ...place, ...size, this.match]
    this.player = spawn(this.program, args, { stdio: 'inherit' })
  }

  /** Gives the window another size. */
  resize(width: number, height: number): void {
    const user32 = koffi.load('user32.dll')
    const find = user32.func('intptr_t FindWindowW(const char16_t *class, const char16_t *title)')
    const move = user32.func(
      'bool MoveWindow(intptr_t window, int x, int y, int width, int height, bool repaint)',
    )
    if (!move(find(null, TITLE), 0, 0, width, height, true)) throw new Error('It has no window.')
  }

  async close(): Promise<void> {
    const { player } = this
    this.player = undefined
    if (!player || player.exitCode !== null) return
    player.kill()
    await once(player, 'exit')
  }
}
