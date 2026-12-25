import { type ChildProcess, spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import { GAMES, type GameId } from '../../src/shared/games.ts'
import { type MatchRow, makeMatch } from '../support/ffmpeg.ts'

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
    const args = ['-loglevel', 'error', ...place, ...size, this.match]
    this.player = spawn(this.program, args, { stdio: 'inherit' })
  }

  async close(): Promise<void> {
    const { player } = this
    this.player = undefined
    if (!player || player.exitCode !== null) return
    player.kill()
    await once(player, 'exit')
  }
}
