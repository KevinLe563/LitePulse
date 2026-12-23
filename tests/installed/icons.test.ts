import { spawnSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { TestApp } from '../e2e/testApp.ts'

/** Where Windows keeps its list of installed programs, and the two that the test adds to it. */
const PROGRAMS = String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall`
const GAMES = ['VALORANT', 'League of Legends']
const entryOf = (game: string) => `${PROGRAMS}\\LitePulse test ${game}`

let app: TestApp
afterEach(async () => {
  for (const game of GAMES) spawnSync('reg', ['delete', entryOf(game), '/f'])
  await app.remove()
})

it('shows the icons of installed games', async () => {
  app = await TestApp.create()
  const picture = join(app.folder, 'game.ico')
  await writeFile(picture, toIcon(await readFile('resources/tray.png')))
  const icons = [picture, `"${process.env.LITEPULSE_APP}",0`]
  for (const [i, game] of GAMES.entries()) {
    for (const [name, value] of Object.entries({ DisplayName: game, DisplayIcon: icons[i] })) {
      spawnSync('reg', ['add', entryOf(game), '/v', name, '/d', value, '/f'])
    }
  }

  await app.open()
  await app.page.getByRole('button', { name: 'Settings' }).click()
  const areThere = () => [...document.images].map((image) => image.naturalWidth > 0)
  await expect.poll(() => app.page.evaluate(areThere)).toEqual([true, true])
})

/** Puts a small picture into the kind of file that Windows uses for icons. */
function toIcon(png: Buffer): Buffer {
  const header = Buffer.from([0, 0, 1, 0, 1, 0, 32, 32, 0, 0, 1, 0, 32, 0, 0, 0, 0, 0, 22, 0, 0, 0])
  header.writeUInt32LE(png.length, 14)
  return Buffer.concat([header, png])
}
