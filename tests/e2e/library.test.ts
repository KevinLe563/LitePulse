import { existsSync, realpathSync } from 'node:fs'
import { cp, readdir, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { hasFfmpeg } from '../support/ffmpeg.ts'
import { copiedFile } from './clipboard.ts'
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

  it('copies a clip for Discord, and makes it smaller only if it has to be', async () => {
    await app.addVideos([{ title: 'Ace' }, { title: 'Huge', size: 30_000_000 }])
    await app.open()
    const { page } = app
    const copy = (title: string) =>
      clip(title).getByRole('button', { name: 'Copy for Discord' }).click()
    const done = page.getByText('Copied. Paste it in Discord with Ctrl+V.')

    await copy('Ace')
    await done.waitFor()
    // The message closes itself before a slow computer has read the clipboard.
    await page.getByRole('button', { name: 'Dismiss' }).click()
    // Windows can have two names for the same folder.
    const original = join(app.libraryFolder, 'Clips', 'Ace.mp4')
    expect(realpathSync.native(await copiedFile(app))).toBe(realpathSync.native(original))

    await copy('Huge')
    await done.waitFor()
    const file = await copiedFile(app)
    expect(basename(file)).toBe('Huge.mp4')
    expect((await stat(file)).size).toBeLessThan(20_000_000)
    expect((await app.ffmpeg.probe(file)).duration).toBeCloseTo(10, 0)
    // The clip itself stays the way it was.
    expect((await stat(join(app.libraryFolder, 'Clips', 'Huge.mp4'))).size).toBe(30_000_000)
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
    // The file is gone a little earlier than the clip in the window, which moves the other one.
    await page.getByRole('button', { name: 'More for Huge', exact: true }).waitFor({
      state: 'detached',
    })

    // Escape never means yes, not even right after a yes.
    await askToDelete('Also huge')
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    expect(await clipNames()).toEqual(['Also huge.mp4'])

    await askToDelete('Also huge')
    await dialog.getByRole('button', { name: 'Delete' }).click()
    await page.getByRole('heading', { name: 'No clips yet' }).waitFor()
  })

  it('selects several clips and deletes them', async () => {
    const createdAt = Date.now()
    const titles = ['Ace', 'Quad kill', 'Triple kill', 'Double kill', 'Kill', 'Death']
    await app.addVideos(
      titles.map((title, i) => ({ title, createdAt: createdAt - i * HOUR, starred: i === 2 })),
    )
    await app.open()
    const { page } = app
    // This Recycle Bin has no room for one of them.
    await app.evaluate(({ shell }) => {
      const { rm } = process.getBuiltinModule('node:fs/promises')
      shell.trashItem = (path) =>
        path.endsWith('Kill.mp4') ? Promise.reject(new Error('Too large')) : rm(path)
    })
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const item = (name: string) => page.getByRole('checkbox', { name })
    const selected = async () => {
      const names = await page.getByRole('checkbox', { checked: true }).allInnerTexts()
      return names.map((text) => titles.find((title) => text.includes(title)))
    }

    await button('Select').click()
    expect(await button('Delete').isDisabled()).toBe(true)
    await item('Quad kill').click()
    await item('Kill')
      .last()
      .click({ modifiers: ['Shift'] })
    expect(await selected()).toEqual(['Quad kill', 'Triple kill', 'Double kill', 'Kill'])
    await item('Double kill').click()
    await page.getByRole('heading', { name: '3 selected' }).waitFor()

    await button('Delete').click()
    await page.getByText("They'll go to the Recycle Bin. 1 of them is starred.").waitFor()
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
    expect(await clipNames()).toHaveLength(6)
    await page.keyboard.press('Delete')
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
    await page.getByText("“Kill” can't go to the Recycle Bin").waitFor()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
    await page.getByText('Moved 2 clips to the Recycle Bin').waitFor()
    await page.getByRole('heading', { name: 'Clips' }).waitFor()
    expect(await clipNames()).toEqual(['Ace.mp4', 'Death.mp4', 'Double kill.mp4'])

    // The same way as in the folders of Windows, without any buttons.
    await clip('Death').click({ modifiers: ['Control'] })
    expect(await selected()).toEqual(['Death'])
    await page.keyboard.press('Escape')
    expect(await page.getByRole('checkbox').count()).toBe(0)
    await button('Select').click()
    await button('Select all').click()
    await page.getByRole('heading', { name: '3 selected' }).waitFor()
    await button('Delete').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
    await page.getByRole('heading', { name: 'No clips yet' }).waitFor()
    expect(await clipNames()).toEqual([])
  })

  it('shows the videos of one game', async () => {
    const createdAt = Date.now()
    await app.addVideos([
      { title: 'Ace', createdAt },
      { title: 'Pentakill', game: 'league', createdAt: createdAt - HOUR },
      { title: 'Baron steal', game: 'league', createdAt: createdAt - 2 * HOUR, starred: true },
      { title: 'Whole match', kind: 'recording' },
    ])
    const [folder, name] = [join(app.libraryFolder, 'Clips'), 'From a friend.mp4']
    await cp(join(folder, 'Ace.mp4'), join(folder, name))
    await app.open()
    const { page } = app
    await app.evaluate(({ shell }) => {
      const { rm } = process.getBuiltinModule('node:fs/promises')
      shell.trashItem = (path) => rm(path)
    })
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const filter = page.getByRole('combobox', { name: 'Game' })
    const expectClips = async (...titles: string[]) => {
      await expect.poll(() => page.getByRole('listitem').count()).toBe(titles.length)
      for (const title of titles) await clip(title).waitFor()
    }

    await expectClips('From a friend', 'Ace', 'Pentakill', 'Baron steal')
    const options = await filter.getByRole('option').allTextContents()
    expect(options).toEqual(['All games', 'VALORANT', 'League of Legends', 'Other'])
    await filter.selectOption('Other')
    await expectClips('From a friend')
    await filter.selectOption('League of Legends')
    await expectClips('Pentakill', 'Baron steal')
    await button('Starred').click()
    await expectClips('Baron steal')
    await button('Starred').click()

    // Only selects what the filter shows, which is over once that game has no clips left.
    await button('Select').click()
    await button('Select all').click()
    await button('Delete').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
    await page.getByText('Moved 2 clips to the Recycle Bin').waitFor()
    await expectClips('From a friend', 'Ace')
    expect(await clipNames()).toEqual(['Ace.mp4', name])

    // With just one game, there is nothing to choose from.
    await page.getByRole('button', { name: 'Recordings' }).click()
    await expectClips('Whole match')
    expect(await filter.count()).toBe(0)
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

  it('plays a clip under the mouse, until the player switches to a game', async () => {
    await app.addVideos([{ title: 'Ace' }])
    await app.open()
    const preview = app.page.locator('li video')
    await clip('Ace').getByText('Ace').hover()
    await preview.waitFor()
    // The mouse is still there, but the window is no longer in use.
    await app.page.evaluate(() => dispatchEvent(new Event('blur')))
    await expect.poll(() => preview.count()).toBe(0)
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

  it('only keeps clips for as long as the player wants', async () => {
    const day = 24 * HOUR
    await app.addVideos([
      { title: 'Starred', createdAt: Date.now() - 40 * day, starred: true },
      { title: 'Old', createdAt: Date.now() - 40 * day },
      { title: 'New', createdAt: Date.now() - 2 * day },
    ])
    await app.open()
    const { page } = app
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('button', { name: 'Storage' }).click()
    await page.getByRole('combobox', { name: 'Keep recordings for' }).selectOption('3 days')
    const time = page.getByRole('combobox', { name: 'Keep clips for' })
    await time.selectOption('1 month')
    await page.getByRole('heading', { name: 'Delete 1 clip?' }).waitFor()
    await page.getByRole('button', { name: 'Cancel' }).click()
    expect(await time.locator('option:checked').textContent()).toBe('No time limit')
    expect(await clipNames()).toHaveLength(3)

    await time.selectOption('1 month')
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
    await expect.poll(clipNames).toEqual(['New.mp4', 'Starred.mp4'])
    expect(await time.locator('option:checked').textContent()).toBe('1 month')
  })
})
