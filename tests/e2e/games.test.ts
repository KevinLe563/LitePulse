import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { hasFfmpeg } from '../support/ffmpeg.ts'
import { UpdateServer } from '../support/updateServer.ts'
import { TestApp } from './testApp.ts'

const DAY = 24 * 60 * 60_000
const VALORANT_FILE = expect.stringMatching(/^valorant-\w{8}\.mjs$/)

/** What the list says about games that haven't been played yet. */
const FINDS = 'Finds kills, deaths and assists'
const TFT = [
  'Teamfight Tactics Beta',
  'Finds won and lost rounds, and the end of the match',
  'Download',
]
const AIMLABS = ['Aimlabs Beta', 'Finds the start and end of each task', 'Download']
const COUNTER_STRIKE = ['Counter-Strike 2 Beta', FINDS, 'Download']
const TARKOV = ['Escape from Tarkov Beta', 'Finds kills and deaths', 'Download']
const LEAGUE = ['League of Legends Beta', FINDS, 'Download']

describe.skipIf(!hasFfmpeg)('the games', () => {
  let app: TestApp
  afterEach(() => app.remove())

  const recorder = () => app.page.getByRole('region', { name: 'Recorder' })
  const openGames = () => app.page.getByRole('button', { name: 'Settings' }).click()
  const files = () => readdir(app.gamesFolder).catch(() => [])
  /** Everything that the page says about the games, line by line. */
  const list = async () => {
    const text = await app.page.getByRole('region', { name: 'Games', exact: true }).innerText()
    return text.split('\n').filter((line) => line && !/KB$/.test(line))
  }

  it('are none at first, and the player downloads them', async () => {
    app = await TestApp.create({ games: undefined })
    const server = await UpdateServer.start('0.0.1', Buffer.from(''))
    app.updateConfig = join(app.folder, 'app-update.yml')
    await writeFile(app.updateConfig, server.config('unused'))
    await app.open()
    const { page } = app
    await recorder().getByText('No games yet').waitFor()
    await page.getByRole('button', { name: 'Choose games' }).click()
    expect(await list()).toEqual([
      'Download the games you want LitePulse to record',
      ...['All games', ...AIMLABS, ...COUNTER_STRIKE, ...TARKOV, ...LEAGUE, ...TFT],
      ...['VALORANT', FINDS, 'Download'],
    ])
    expect(await files()).toEqual([])
    // A game that isn't installed has a drawn icon instead of a broken picture.
    const hasIcons = () => [...document.images].every((image) => image.naturalWidth > 0)
    await expect.poll(() => page.evaluate(hasIcons)).toBe(true)

    await page.getByRole('button', { name: 'Download VALORANT' }).click()
    await page.getByRole('region', { name: 'Downloaded' }).getByText('VALORANT').waitFor()
    expect(await files()).toEqual([VALORANT_FILE])
    await recorder().getByText('Waiting for VALORANT').waitFor()

    // Without a connection, there is only one of them.
    await server.stop()
    await page.getByRole('button', { name: 'Download League of Legends' }).click()
    await page.getByText("Couldn't download League of Legends. Check your connection.").waitFor()
    await app.close()
    await app.open()
    await openGames()
    const more = ['More games', ...AIMLABS, ...COUNTER_STRIKE, ...TARKOV, ...LEAGUE, ...TFT]
    await expect.poll(list).toEqual(['Downloaded', 'VALORANT', FINDS, ...more])
  })

  it('can be searched, also by the names that players use', async () => {
    app = await TestApp.create()
    await app.open()
    await openGames()
    const search = app.page.getByRole('searchbox', { name: 'Search games' })
    for (const [text, ...found] of [
      [' LOL', 'More games', ...LEAGUE],
      ['tft', 'More games', ...TFT],
      ['cs2', 'More games', ...COUNTER_STRIKE],
      ['counterstrike', 'More games', ...COUNTER_STRIKE],
      ['eft', 'More games', ...TARKOV],
      ['valo', 'Downloaded', 'VALORANT', FINDS],
    ]) {
      await search.fill(text)
      await expect.poll(list).toEqual(found)
    }
    await search.fill('chess')
    await expect.poll(list).toEqual(['No games found'])
  })

  it('are sorted by when they were played', async () => {
    const lastPlayed = { valorant: Date.now() - DAY, league: Date.now() - 3 * DAY }
    app = await TestApp.create({ lastPlayed, games: {} })
    await app.open()
    await openGames()
    const valorant = ['VALORANT', 'Last played yesterday']
    const league = (day: string) => ['League of Legends Beta', `Last played ${day}`]
    expect((await list()).slice(1)).toEqual([
      ...['Recently played', ...valorant, 'Download', ...league('3 days ago'), 'Download'],
      ...['More games', ...AIMLABS, ...COUNTER_STRIKE, ...TARKOV, ...TFT],
    ])

    // It counts as played whether LitePulse records it or not.
    await writeFile(app.gameFile, 'match.mp4\nleague')
    await expect.poll(list).toContain('Last played today')
    expect((await app.state()).recorder.state).toBe('waiting')
    for (const name of ['VALORANT', 'League of Legends']) {
      await app.page.getByRole('button', { name: `Download ${name}` }).click()
      await app.page.getByRole('button', { name: `Download ${name}` }).waitFor({ state: 'hidden' })
    }
    const downloaded = ['Downloaded', ...league('today'), ...valorant]
    const more = ['More games', ...AIMLABS, ...COUNTER_STRIKE, ...TARKOV, ...TFT]
    await expect.poll(list).toEqual([...downloaded, ...more])
  })

  it('can have black bars cut off, but only on a wide screen', async () => {
    app = await TestApp.create()
    await app.open()
    await openGames()
    await app.page.getByRole('button', { name: /^VALORANT/ }).click()
    const crop = app.page.getByLabel('Cut off black bars')
    await app.page.getByLabel('Keep full recordings').waitFor()
    expect(await crop.count()).toBe(0)
    await app.evaluate(({ screen }) => {
      const [display] = screen.getAllDisplays()
      const size = { width: 3840, height: 1080 }
      screen.getAllDisplays = () => [{ ...display, size }]
    })
    // Any change brings the news to the window.
    await app.page.getByLabel('Keep full recordings').click()
    await crop.check()
    await expect.poll(async () => (await app.state()).settings.games.valorant?.cropSides).toBe(true)
  })

  it('can be removed, but their videos stay', async () => {
    app = await TestApp.create()
    await app.addVideos([{ title: 'Ace' }])
    await app.open()
    const { page } = app
    await openGames()
    await expect.poll(files).toEqual([VALORANT_FILE])
    await page.getByRole('button', { name: /^VALORANT/ }).click()
    await page.getByRole('button', { name: 'Back to all games' }).click()
    await page.getByRole('button', { name: /^VALORANT/ }).click()
    await page.getByRole('button', { name: 'Remove' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click()
    await page.getByRole('button', { name: 'Download VALORANT' }).waitFor()
    await expect.poll(files).toEqual([])
    await recorder().getByText('No games yet').waitFor()
    await page.getByRole('button', { name: /^Clips/ }).click()
    await page.getByRole('listitem').getByText('Ace').waitFor()
  })

  it('are never downloaded on their own, not even after an update from an old version', async () => {
    app = await TestApp.create({ games: undefined })
    await mkdir(dirname(app.logFile), { recursive: true })
    await writeFile(app.logFile, 'LitePulse 0.2.0 on win32\n')
    await app.open()
    await recorder().getByText('No games yet').waitFor()
    expect(await files()).toEqual([])
  })
})
