import { createHash } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { build, type Plugin, type Rolldown } from 'vite'
import type { PackFile } from '../src/main/games/packs.ts'
import { GAME_IDS, type GameId } from '../src/shared/games.ts'

const FOLDER = join('dist', 'games')
const MODULE = 'virtual:game-packs'

/**
 * Builds the files that the player downloads for each game into `dist/games`. The app itself
 * only gets their names, sizes and checksums, by importing `virtual:game-packs`.
 */
export function gamePacks(): Plugin {
  return {
    name: 'game-packs',
    resolveId: (id) => (id === MODULE ? `\0${MODULE}` : undefined),
    async load(id) {
      if (id !== `\0${MODULE}`) return undefined
      await rm(FOLDER, { recursive: true, force: true })
      await mkdir(FOLDER, { recursive: true })
      const files = await Promise.all(GAME_IDS.map(async (game) => [game, await buildPack(game)]))
      return `export default ${JSON.stringify(Object.fromEntries(files))}`
    },
  }
}

async function buildPack(game: GameId): Promise<PackFile> {
  const { output } = (await build({
    configFile: false,
    logLevel: 'warn',
    build: {
      ssr: resolve('src/main/games', game, 'index.ts'),
      target: 'node24',
      minify: true,
      write: false,
    },
  })) as Rolldown.RolldownOutput
  const code = output[0].code
  const sha512 = createHash('sha512').update(code).digest('hex')
  const name = `${game}-${sha512.slice(0, 8)}.mjs`
  await writeFile(join(FOLDER, name), code)
  return { name, size: Buffer.byteLength(code), sha512 }
}
