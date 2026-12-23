import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { hasFfmpeg } from '../support/ffmpeg.ts'
import { TestApp } from './testApp.ts'

const HOUR = 3_600_000

describe.skipIf(!hasFfmpeg)('the library', () => {
  let app: TestApp
  beforeEach(async () => {
    app = await TestApp.create()
  })
  afterEach(() => app.remove())

  const clip = (title: string) => app.page.getByRole('listitem').filter({ hasText: title })
  const clipNames = () => readdir(join(app.libraryFolder, 'Clips')).then((names) => names.sort())

  it('stars, renames and deletes clips', async () => {
    const createdAt = Date.now()
    await app.addVideos([
      { title: 'Ace', createdAt },
      { title: 'Double kill', createdAt: createdAt - HOUR },
      { title: 'Oops', createdAt: createdAt - 2 * HOUR },
    ])
    await app.open()
    const { page } = app

    await clip('Ace').getByRole('button', { name: 'Star' }).click()
    await page.getByRole('button', { name: 'Starred' }).click()
    await expect.poll(() => page.getByRole('listitem').count()).toBe(1)
    await page.getByRole('button', { name: 'Starred' }).click()

    await clip('Double kill').getByRole('button', { name: 'More for' }).click()
    await page.getByRole('button', { name: 'Rename' }).click()
    await page.getByRole('textbox', { name: 'Name' }).fill('Ninja defuse')
    await page.keyboard.press('Enter')
    await clip('Ninja defuse').waitFor()

    // There may be no Recycle Bin where this test runs, so it gets one of its own.
    const bin = join(app.folder, 'bin.mp4')
    await app.evaluate(({ shell }, target) => {
      const { rename } = process.getBuiltinModule('node:fs/promises')
      shell.trashItem = (path) => rename(path, target)
    }, bin)
    await clip('Oops').getByRole('button', { name: 'More for' }).click()
    await page.getByRole('button', { name: 'Delete' }).click()
    await page.getByText('Moved “Oops” to the Recycle Bin').waitFor()
    expect(existsSync(bin)).toBe(true)

    await app.close()
    await app.open()
    const { videos } = await app.state()
    expect(videos.map(({ title, starred }) => [title, starred])).toEqual([
      ['Ace', true],
      ['Ninja defuse', false],
    ])
  })

  it('asks before it deletes something for good', async () => {
    await app.addVideos([{ title: 'Huge' }, { title: 'Also huge', createdAt: 0 }])
    await app.open()
    const { page } = app
    await app.evaluate(({ shell }) => {
      shell.trashItem = () => Promise.reject(new Error('Too large'))
    })
    const askToDelete = async (title: string) => {
      await page.getByRole('button', { name: `More for ${title}`, exact: true }).click()
      await page.getByRole('button', { name: 'Delete', exact: true }).click()
      await page.getByRole('heading', { name: 'Delete permanently?' }).waitFor()
    }
    const dialog = page.getByRole('dialog')

    await askToDelete('Huge')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    expect(await clipNames()).toEqual(['Also huge.mp4', 'Huge.mp4'])

    await askToDelete('Huge')
    await dialog.getByRole('button', { name: 'Delete' }).click()
    await expect.poll(clipNames).toEqual(['Also huge.mp4'])

    // Escape never means yes, not even right after a yes.
    await askToDelete('Also huge')
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    expect(await clipNames()).toEqual(['Also huge.mp4'])

    await askToDelete('Also huge')
    await dialog.getByRole('button', { name: 'Delete' }).click()
    await page.getByRole('heading', { name: 'No clips yet' }).waitFor()
  })

  it('opens a clip from its picture and from its name', async () => {
    await app.addVideos([{ title: 'Ace' }])
    await app.open()
    const { page } = app
    for (const part of [clip('Ace').locator('img'), clip('Ace').getByText('Ace')]) {
      await part.click()
      await page.getByRole('heading', { name: 'Ace' }).waitFor()
      await page.getByRole('button', { name: 'Back' }).click()
    }
  })

  it('lets a clip be dragged into another program', async () => {
    await app.addVideos([{ title: 'Ace' }])
    await app.open()
    await app.evaluate(({ BrowserWindow }) => {
      const { webContents } = BrowserWindow.getAllWindows()[0]
      webContents.startDrag = ({ file }) => Object.assign(globalThis, { dragged: file })
    })
    await clip('Ace').getByText('Ace').hover()
    await app.page.mouse.down()
    await app.page.mouse.move(600, 500, { steps: 5 })
    await app.page.mouse.up()
    await expect
      .poll(() => app.evaluate(() => (globalThis as { dragged?: string }).dragged))
      .toBe(join(app.libraryFolder, 'Clips', 'Ace.mp4'))
  })

  it('deletes the oldest videos when the cap is lowered, but never starred ones', async () => {
    const createdAt = Date.now()
    const size = 400 * 1024 ** 2
    await app.addVideos([
      { title: 'Oldest', size, createdAt: createdAt - 3 * HOUR, starred: true },
      { title: 'Older', size, createdAt: createdAt - 2 * HOUR },
      { title: 'Newer', size, createdAt: createdAt - HOUR },
      { title: 'Newest', size, createdAt },
    ])
    await app.open()
    const { page } = app
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('button', { name: 'Storage' }).click()
    const cap = page.getByRole('textbox', { name: 'Storage limit' })

    await cap.fill('1')
    await cap.press('Enter')
    await page.getByRole('heading', { name: 'Delete 2 videos?' }).waitFor()
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect.poll(() => cap.inputValue()).toBe('50')
    expect(await clipNames()).toHaveLength(4)

    await cap.fill('1')
    await cap.press('Enter')
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
    await expect.poll(clipNames).toEqual(['Newest.mp4', 'Oldest.mp4'])
  })
})
