import { spawnSync } from 'node:child_process'
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { TestApp } from '../e2e/testApp.ts'

/**
 * Where Windows keeps its lists of installed programs, and what the test adds to each. Only an
 * administrator can change the ones for everybody.
 */
const LIST = String.raw`Microsoft\Windows\CurrentVersion\Uninstall`
const GAMES = {
  VALORANT: `HKCU\\Software\\${LIST}\\LitePulse test 1`,
  'Teamfight Tactics': `HKLM\\Software\\${LIST}\\LitePulse test 2`,
  Aimlabs: `HKLM\\Software\\WOW6432Node\\${LIST}\\LitePulse test 3`,
  // Counter-Strike 2 under its old name. Steam itself would put this into another list.
  'Counter-Strike: Global Offensive': `HKCU\\Software\\${LIST}\\Steam App 730`,
}

/** Riot also keeps the icons of its games here. */
const RIOT_FILES = join(process.env.ProgramData ?? '', 'Riot Games', 'Metadata')
const LEAGUE_FILES = join(RIOT_FILES, 'league_of_legends.live')

let app: TestApp
afterEach(async () => {
  await rm(LEAGUE_FILES, { recursive: true, force: true })
  for (const entry of Object.values(GAMES)) spawnSync('reg', ['delete', entry, '/f'])
  await app.remove()
})

it.skipIf(!process.env.CI)('shows the icons of installed games', async () => {
  app = await TestApp.create()
  const picture = join(app.folder, 'game.ico')
  await writeFile(picture, toIcon(await readFile('resources/tray.png')))
  const files = [picture, `"${process.env.LITEPULSE_APP}",0`, picture, picture]
  for (const [i, [game, entry]] of Object.entries(GAMES).entries()) {
    for (const [name, value] of Object.entries({ DisplayName: game, DisplayIcon: files[i] })) {
      spawnSync('reg', ['add', entry, '/v', name, '/d', value, '/f'])
    }
  }

  await mkdir(LEAGUE_FILES, { recursive: true })
  await copyFile(picture, join(LEAGUE_FILES, 'league_of_legends.live.ico'))

  await app.open()
  await app.page.getByRole('button', { name: 'Settings' }).click()
  const icons = app.page.locator('img[src^="media://icon/"]')
  const areThere = (images: Element[]) =>
    images.map((image) => (image as HTMLImageElement).naturalWidth > 0)
  await expect.poll(() => icons.evaluateAll(areThere)).toEqual([true, true, true, true, true])
})

/** Puts a small picture into the kind of file that Windows uses for icons. */
function toIcon(png: Buffer): Buffer {
  const header = Buffer.from([0, 0, 1, 0, 1, 0, 32, 32, 0, 0, 1, 0, 32, 0, 0, 0, 0, 0, 22, 0, 0, 0])
  header.writeUInt32LE(png.length, 14)
  return Buffer.concat([header, png])
}
