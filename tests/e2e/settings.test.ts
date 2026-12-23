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
  const forecast = (clips: string) =>
    app.page.getByText(`With these rules, your last recording would give ${clips}.`).waitFor()

  it('shows at once what the rules for clips would do, and remembers them', async () => {
    const { page } = app
    await forecast('2 clips')
    await field('Kills in a row').fill('3')
    await page.keyboard.press('Enter')
    await forecast('1 clip')
    await page.getByRole('checkbox', { name: 'Deaths' }).click()
    await forecast('2 clips')
    await field('Kills in a row').fill('99')
    await page.keyboard.press('Enter')
    await expect.poll(() => field('Kills in a row').inputValue()).toBe('5')
    await expect
      .poll(async () => (await app.savedSettings()).games.valorant.autoClip)
      .toMatchObject({ minKills: 5, deaths: true, secondsBefore: 8 })

    await app.close()
    await app.open()
    await app.page.getByRole('button', { name: 'Settings' }).click()
    expect(await field('Kills in a row').inputValue()).toBe('5')
  })

  it('takes a new key for clips by pressing it', async () => {
    const { page } = app
    const hotkey = page.getByRole('button', { name: 'Key to save a clip' })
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
    const count = () => app.page.getByRole('navigation').getByText('Recordings').textContent()

    await expect.poll(count).toBe('Recordings1')
    await choose(other)
    await app.page.getByRole('button', { name: 'Change' }).click()
    await app.page.getByText(other).waitFor()
    await expect.poll(count).toBe('Recordings0')
    await choose(app.libraryFolder)
    await app.page.getByRole('button', { name: 'Change' }).click()
    await expect.poll(count).toBe('Recordings1')
  })
})
