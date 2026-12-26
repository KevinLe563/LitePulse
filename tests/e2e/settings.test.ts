import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { GameEvent } from '../../src/shared/events.ts'
import { hasFfmpeg } from '../support/ffmpeg.ts'
import { TestApp } from './testApp.ts'

describe.skipIf(!hasFfmpeg)('the settings', () => {
  let app: TestApp
  beforeEach(async () => {
    app = await TestApp.create()
    const kill = (time: number): GameEvent => ({ kind: 'kill', time })
    const events: GameEvent[] = [
      kill(20),
      kill(24),
      kill(80),
      { kind: 'death', time: 130 },
      kill(200),
      kill(206),
      kill(209),
    ]
    await app.addVideos([{ kind: 'recording', title: 'Match', duration: 240, events }])
    await app.open()
    await app.page.getByRole('button', { name: 'Settings' }).click()
  })
  afterEach(() => app.remove())

  const field = (name: string) => app.page.getByRole('textbox', { name })
  const openGame = () => app.page.getByRole('button', { name: /^VALORANT/ }).click()
  const openPage = (name: string) =>
    app.page.getByRole('navigation', { name: 'Settings' }).getByRole('button', { name }).click()
  const forecast = (clips: string) =>
    app.page.getByText(`Your last recording would get ${clips}`, { exact: true }).waitFor()

  it('shows at once what the rules for clips would do, and remembers them', async () => {
    const { page } = app
    // The games come first, without having to look for them.
    await openGame()
    await forecast('2 clips')
    await field('Kills in a row').fill('3')
    await page.keyboard.press('Enter')
    await forecast('1 clip')
    await page.getByRole('button', { name: 'Deaths' }).click()
    await forecast('2 clips')
    await field('Kills in a row').fill('99')
    await page.keyboard.press('Enter')
    await expect.poll(() => field('Kills in a row').inputValue()).toBe('5')
    await expect
      .poll(async () => (await app.savedSettings()).games.valorant?.autoClip)
      .toMatchObject({ minKills: 5, deaths: true, secondsBefore: 8 })

    await app.close()
    await app.open()
    await app.page.getByRole('button', { name: 'Settings' }).click()
    await openGame()
    expect(await field('Kills in a row').inputValue()).toBe('5')
  })

  it('takes a new key for clips by pressing it', async () => {
    const { page } = app
    await openPage('Hotkey')
    const hotkey = page.getByRole('button', { name: 'Clip hotkey' })
    await hotkey.click()
    await page.keyboard.press('Control+Shift+K')
    await expect.poll(() => hotkey.textContent()).toBe('Ctrl+Shift+K')
    const isRegistered = () =>
      app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('Ctrl+Shift+K'))
    await expect.poll(isRegistered).toBe(true)

    // A letter on its own is needed for chatting.
    await hotkey.click()
    await page.keyboard.press('k')
    await page.keyboard.press('Escape')
    expect(await hotkey.textContent()).toBe('Ctrl+Shift+K')

    await hotkey.click()
    await page.keyboard.press('Backspace')
    await expect.poll(() => hotkey.textContent()).toBe('None')
    await expect.poll(async () => (await app.savedSettings()).clipHotkey).toBe('')
  })

  it('moves to another folder and back without losing anything', async () => {
    const other = `${app.folder}/other`
    const choose = (folder: string) =>
      app.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] })
      }, folder)
    const count = () => app.page.getByRole('button', { name: /^Recordings/ }).textContent()

    await openPage('Storage')
    await expect.poll(count).toBe('Recordings1')
    await choose(other)
    await app.page.getByRole('button', { name: 'Change' }).click()
    await app.page.getByText(other).waitFor()
    await expect.poll(count).toBe('Recordings0')
    await choose(app.libraryFolder)
    await app.page.getByRole('button', { name: 'Change' }).click()
    await expect.poll(count).toBe('Recordings1')
  })

  it('is light at first, and switches to the dark theme at once', async () => {
    const isDark = () => app.page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)
    const background = () =>
      app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBackgroundColor())
    const page = () => app.page.evaluate(() => getComputedStyle(document.documentElement).color)

    expect(await isDark()).toBe(false)
    const light = { background: await background(), text: await page() }
    await openPage('General')
    await app.page.getByRole('combobox', { name: 'Theme' }).selectOption({ label: 'Dark' })
    await expect.poll(isDark).toBe(true)
    expect(await background()).not.toBe(light.background)
    expect(await page()).not.toBe(light.text)

    await app.close()
    await app.open()
    expect(await isDark()).toBe(true)
  })

  it('are saved before the app closes, even when the disk is slow', async () => {
    await app.open()
    await app.evaluate(() => {
      const files = process.getBuiltinModule('node:fs/promises')
      const { syncBuiltinESMExports } = process.getBuiltinModule('node:module')
      const { writeFile } = files
      files.writeFile = async (...args) => {
        await new Promise((resolve) => setTimeout(resolve, 1500))
        await writeFile(...args)
      }
      syncBuiltinESMExports()
    })
    // Nobody waits for the answer.
    await app.page.evaluate(() => void window.litepulse.call('updateSettings', { fps: 30 }))
    await expect.poll(async () => (await app.state()).settings.fps).toBe(30)
    await app.close()
    expect((await app.savedSettings()).fps).toBe(30)
  })
})
