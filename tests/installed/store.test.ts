import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Settings } from '../../src/shared/settings.ts'
import { copiedFile } from '../e2e/clipboard.ts'
import { TestApp } from '../e2e/testApp.ts'
import { PretendGame } from './pretendGame.ts'

/** What Windows calls the installed app, which is in the names of its folders. */
const { LITEPULSE_STORE = '', APPDATA = '', LOCALAPPDATA = '' } = process.env
const FOLDER = join(LOCALAPPDATA, 'Packages', LITEPULSE_STORE, 'LocalState')
/** Where LitePulse has its settings if it doesn't come from the Store. */
const OLD_FOLDER = join(APPDATA, 'LitePulse')
const TASK = String.raw`HKCU\Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\SystemAppData`

describe.skipIf(!LITEPULSE_STORE || !process.env.CI)('the app from the Store', () => {
  let app: TestApp
  let game: PretendGame | undefined
  beforeEach(async () => {
    app = await TestApp.create()
    await rm(FOLDER, { recursive: true, force: true })
    await mkdir(OLD_FOLDER, { recursive: true })
    const settings: Partial<Settings> = { libraryFolder: app.libraryFolder, theme: 'dark' }
    await writeFile(join(OLD_FOLDER, 'settings.json'), JSON.stringify(settings))
    app.ownFolder = FOLDER
  })
  afterEach(async () => {
    await game?.close()
    game = undefined
    await app.remove()
    await rm(OLD_FOLDER, { recursive: true, force: true })
  })

  const openGeneralSettings = async () => {
    await app.page.getByRole('button', { name: 'Settings' }).click()
    await app.page.getByRole('button', { name: 'General' }).click()
  }

  it('keeps earlier settings, and has everything for its games', async () => {
    await app.open()
    const { settings } = await app.state()
    expect(settings).toMatchObject({ libraryFolder: app.libraryFolder, theme: 'dark' })
    expect(existsSync(app.logFile)).toBe(true)

    const { page } = app
    await openGeneralSettings()
    expect(await page.getByRole('checkbox', { name: 'Update automatically' }).count()).toBe(0)
    expect(await page.getByRole('button', { name: 'Check for updates' }).count()).toBe(0)

    // The games come along with the app, so this needs no connection.
    await app.evaluate(({ session }) =>
      session.defaultSession.enableNetworkEmulation({ offline: true }),
    )
    await page.evaluate(() => window.litepulse.call('addGame', 'valorant'))
    expect(Object.keys((await app.state()).settings.games)).toEqual(['valorant'])
  })

  it('copies files that other programs can open', async () => {
    await app.addVideos([{ title: 'Huge', size: 30_000_000 }])
    await app.open()
    const { page } = app
    await page.getByRole('listitem').filter({ hasText: 'Huge' }).hover()
    await page.getByRole('button', { name: 'Copy for Discord' }).click()
    await page.getByText('Copied. Paste it in Discord with Ctrl+V.').waitFor()
    // This test isn't part of the app, and sees the same files as Discord.
    expect((await stat(await copiedFile(app))).size).toBeLessThan(20_000_000)
  })

  it('starts with Windows until the player turns it off', async () => {
    const toggle = () => app.page.getByRole('checkbox', { name: 'Start with Windows' })
    const restart = async () => {
      await app.close()
      await app.open()
      await openGeneralSettings()
    }
    await app.open()
    await expect.poll(startupState).toBe(2)
    await openGeneralSettings()
    expect(await toggle().isChecked()).toBe(true)

    await toggle().click()
    await expect.poll(startupState).toBe(0)
    await restart()
    expect(await toggle().isChecked()).toBe(false)
    expect(startupState()).toBe(0)
    await toggle().click()
    await expect.poll(startupState).toBe(2)
  })

  it('leaves no border around the game', async () => {
    game = await PretendGame.create(app.folder, 30, [])
    await app.open()
    await app.page.evaluate(() => window.litepulse.call('addGame', 'valorant'))
    game.open()
    const recorder = app.page.getByRole('region', { name: 'Recorder' })
    await recorder.getByText(/Kills\s*0/).waitFor()
    await setTimeout(8000)
    await mkdir('test-results', { recursive: true })
    const screen = ['-f', 'gdigrab', '-i', 'desktop', '-frames:v', '1', '-y']
    await app.ffmpeg.run([...screen, join('test-results', 'Store.png')])
  })
})

/** What Windows remembers about the app's startup task: 0 is off, 1 turned off in Windows, 2 on. */
function startupState(): number | undefined {
  const key = `${TASK}\\${LITEPULSE_STORE}\\LitePulse`
  const { stdout } = spawnSync('reg', ['query', key, '/v', 'State'], { encoding: 'utf8' })
  const state = stdout.match(/REG_DWORD\s+0x(\d+)/)?.[1]
  return state === undefined ? undefined : Number(state)
}
