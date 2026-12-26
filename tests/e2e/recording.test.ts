import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GameId } from '../../src/shared/games.ts'
import { DEFAULT_GAME_SETTINGS } from '../../src/shared/settings.ts'
import { AimlabsHistory } from '../support/aimlabsHistory.ts'
import { CounterStrike } from '../support/counterStrike.ts'
import { hasFfmpeg, makeMatch, makeRounds } from '../support/ffmpeg.ts'
import { LeagueServer, PLAYER } from '../support/leagueServer.ts'
import { PATIENCE } from '../support/patience.ts'
import { TestApp } from './testApp.ts'

describe.skipIf(!hasFfmpeg)('recording a game', () => {
  let app: TestApp
  let match: string
  beforeEach(async () => {
    const games = DEFAULT_GAME_SETTINGS
    app = await TestApp.create({ games, recordSound: false, quality: 'small' })
    match = join(app.folder, 'match.mp4')
    await makeMatch(match, 40, [
      { at: 3, killer: 'me', victim: 'enemy' },
      { at: 6, killer: 'me', victim: 'enemy', headshot: true, names: [90, 130] },
      { at: 13, killer: 'enemy', victim: 'me' },
    ])
  })
  afterEach(() => app.remove())

  const openGame = (game: GameId = 'valorant', video = match) =>
    writeFile(app.gameFile, `${video}\n${game}`)
  const closeGame = () => rm(app.gameFile)
  const recorder = () => app.page.getByRole('region', { name: 'Recorder' })
  const kinds = (events: Array<{ kind: string }>) => events.map((event) => event.kind)

  it('starts with the game, counts and clips along, and stops with the game', async () => {
    await app.open()
    await recorder().getByText('Waiting for a game').waitFor()
    const updateButton = app.page.getByRole('button', { name: 'Check for updates' })
    await updateButton.waitFor()

    await openGame()
    await recorder()
      .getByText(/Kills\s*2/)
      .waitFor()
    // An update would end the recording.
    expect(await updateButton.count()).toBe(0)
    await recorder()
      .getByText(/Deaths\s*1/)
      .waitFor()
    // The double kill has become a clip while the game goes on.
    await app.page.getByRole('listitem').getByText('Double kill').waitFor()
    await recorder().getByRole('button', { name: 'Clip last 30s' }).click()
    await recorder()
      .getByText(/Clips\s*2/)
      .waitFor()

    await closeGame()
    await recorder().getByText('Waiting for a game').waitFor()
    await app.page.getByRole('button', { name: 'Recordings' }).click()
    await app.page.getByRole('img', { name: '2 kills, 1 death' }).waitFor()

    const { videos } = await app.state()
    const recording = videos.find((video) => video.kind === 'recording')
    if (!recording) throw new Error('The recording is not there')
    expect(kinds(recording.events)).toEqual(['kill', 'kill', 'death', 'bookmark'])
    expect(recording.events[1].headshot).toBe(true)
    const { duration, width, height } = await app.ffmpeg.probe(
      join(app.libraryFolder, recording.file),
    )
    expect(duration).toBeCloseTo(recording.duration, 1)
    expect([width, height]).toEqual([1280, 720])

    const clips = videos.filter((video) => video.kind === 'clip')
    expect(clips.map((clip) => kinds(clip.events))).toContainEqual(['kill', 'kill'])
    expect(clips.map((clip) => kinds(clip.events))).toContainEqual(['kill', 'kill', 'death'])
  })

  it('asks League of Legends what happens in a match', async () => {
    const league = await LeagueServer.start(2999, 600)
    try {
      league.kill(PLAYER, 'Before the recording', [], 300)
      await app.open()
      // There are kills in this video too, but only VALORANT is recognized by its picture.
      await openGame('league')
      const overlay = await app.waitForOverlay()
      await overlay.getByText('Recording League of Legends').waitFor()
      const stopButton = recorder().getByRole('button', { name: 'Stop recording' })
      await stopButton.waitFor()
      await sleep(8000)
      league.kill(PLAYER, 'Enemy 1')
      await sleep(3000)
      league.kill(PLAYER, 'Enemy 2')
      league.kill('Friend', 'Enemy 3', [PLAYER])
      league.kill('Enemy 4', PLAYER)
      await recorder()
        .getByText(/Deaths\s*1/)
        .waitFor()
      await stopButton.click()
      await app.page.getByRole('listitem').getByText('Double kill').waitFor()
    } finally {
      await league.stop()
    }

    // It joins the library after its clips.
    const findRecording = async () =>
      (await app.state()).videos.find((video) => video.kind === 'recording')
    const recording = await vi.waitUntil(findRecording, { timeout: 10_000 * PATIENCE })
    expect(recording).toMatchObject({ game: 'league', title: expect.stringMatching(/^League of/) })
    expect(kinds(recording.events)).toEqual(['kill', 'kill', 'assist', 'death'])
    const [first, second] = recording.events
    expect(first.time).toBeGreaterThan(7)
    expect(first.time).toBeLessThan(11)
    expect(second.time - first.time).toBeCloseTo(3, 0)
  })

  it('hears from Counter-Strike 2 what happens in a match', async () => {
    const configs = join(app.folder, 'game', 'csgo', 'cfg')
    await mkdir(configs, { recursive: true })
    const files = () => readdir(configs)
    // The game is already open, and only looks for files when it starts.
    await openGame('cs2')
    await app.open()
    const { page } = app
    const advice = recorder().getByText('Restart Counter-Strike 2 so LitePulse can find highlights')
    await advice.waitFor()
    await closeGame()
    await recorder().getByText('Waiting for a game').waitFor()

    const game = await CounterStrike.start(join(configs, (await files())[0]))
    await openGame('cs2')
    const stopButton = recorder().getByRole('button', { name: 'Stop recording' })
    await stopButton.waitFor()
    expect(await advice.count()).toBe(0)
    await game.join({ kills: 7 })
    await sleep(6000)
    await game.kill(1, 1)
    await sleep(2000)
    await game.kill()
    await game.assist()
    await sleep(1000)
    await game.die()
    await recorder()
      .getByText(/Deaths\s*1/)
      .waitFor()
    await stopButton.click()
    await page.getByRole('listitem').getByText('Double kill').waitFor()

    const findRecording = async () =>
      (await app.state()).videos.find(({ kind, events }) => kind === 'recording' && events.length)
    const recording = await vi.waitUntil(findRecording, { timeout: 10_000 * PATIENCE })
    expect(kinds(recording.events)).toEqual(['kill', 'kill', 'assist', 'death'])
    const [first, second, , death] = recording.events
    expect([first.headshot, second.headshot]).toEqual([true, undefined])
    expect(first.time).toBeGreaterThan(5.5)
    expect(second.time - first.time).toBeCloseTo(2, 0)
    expect(death.time - second.time).toBeCloseTo(1, 0)

    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('button', { name: /^Counter-Strike 2/ }).click()
    await page.getByRole('button', { name: 'Remove' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click()
    await expect.poll(files).toEqual([])
  })

  it('pauses while the player is away', async () => {
    await app.open()
    await openGame()
    await recorder()
      .getByText(/Kills\s*2/)
      .waitFor()
    await writeFile(app.gameFile, `${match}\nvalorant\nidle`)
    await recorder().getByText("Paused while you're away").waitFor()
    await openGame()
    await recorder().getByRole('button', { name: 'Clip last 30s' }).waitFor()
    await closeGame()
    await recorder().getByText('Waiting for a game').waitFor()
    const { videos } = await app.state()
    expect(videos.filter((video) => video.kind === 'recording')).toHaveLength(1)
  })

  it('counts rounds in Teamfight Tactics, and clips the end of the match', async () => {
    const rounds = join(app.folder, 'rounds.mp4')
    await makeRounds(rounds, 60, [
      { from: 0, place: 3, health: 100 },
      { from: 3, place: 3, health: 100, sign: 'dots' },
      { from: 7, place: 3, health: 100, sign: 'tick' },
      { from: 9, place: 2, health: 100 },
      { from: 12, place: 2, health: 100, sign: 'dots' },
      { from: 16, place: 2, health: 100, sign: 'tick' },
      // The match is over, and the game goes back to the lobby.
      { from: 18 },
    ])
    await app.open()
    await openGame('tft', rounds)
    await recorder()
      .getByText(/Won\s*1/)
      .waitFor()
    await recorder()
      .getByText(/Won\s*2/)
      .waitFor({ timeout: 60_000 * PATIENCE })
    await recorder().getByText('Lost').waitFor()
    await app.page.getByRole('listitem').getByText('Victory').waitFor()
    await closeGame()
    await app.page.getByRole('button', { name: 'Recordings' }).click()
    await app.page.getByRole('img', { name: '1 victory, 1 round won' }).waitFor()
  })

  it('marks where a task in Aimlabs began and ended, and can clip all of it', async () => {
    app.home = join(app.folder, 'home')
    const history = new AimlabsHistory(app.home)
    const write = (time: number) => new Date(time).toISOString()
    try {
      await app.open()
      const { page } = app
      await page.getByRole('button', { name: 'Settings' }).click()
      await page.getByRole('button', { name: /^Aimlabs/ }).click()
      await page.getByRole('checkbox', { name: 'Clip automatically' }).click()
      await openGame('aimlabs')
      const stopButton = recorder().getByRole('button', { name: 'Stop recording' })
      await stopButton.waitFor()
      await sleep(10_000)
      history.add('gridshot', write(Date.now() - 6000), write(Date.now()))
      await recorder()
        .getByText(/Tasks\s*1/)
        .waitFor()
      await stopButton.click()
      await recorder().getByText('Recording stopped').waitFor()
      await page.getByRole('button', { name: /^Clips/ }).click()
      await page.getByRole('listitem').getByText('Gridshot').waitFor()
      await page.getByRole('button', { name: 'Recordings' }).click()
      await page.getByRole('img', { name: '1 task' }).waitFor()
    } finally {
      history.close()
    }

    const { videos } = await app.state()
    const [recording] = videos.filter((video) => video.kind === 'recording')
    const [clip] = videos.filter((video) => video.kind === 'clip')
    expect(recording.events).toMatchObject([{ kind: 'task', name: 'Gridshot' }])
    const [{ time, end = 0 }] = recording.events
    // The recording may have begun a bit before the test noticed it.
    expect(time).toBeGreaterThan(3.5)
    expect(time).toBeLessThan(4 + 3 * PATIENCE)
    expect(end - time).toBeCloseTo(6, 1)
    expect(clip.events).toMatchObject([{ kind: 'task', name: 'Gridshot' }])
    // The clip begins a few seconds before the task, and has all of it.
    expect(clip.events[0].time).toBeCloseTo(3, 1)
    expect(clip.duration).toBeGreaterThan(9)
  })

  it('shows at once that it clips, on top of the game or in its window', async () => {
    const setFocus = (isFocused: boolean) =>
      app.evaluate(({ BrowserWindow }, isFocused) => {
        const [window] = BrowserWindow.getAllWindows().filter((window) => window.isFocusable())
        window.isFocused = () => isFocused
      }, isFocused)
    await app.open()
    await setFocus(false)
    await openGame()
    const greeting = await app.waitForOverlay()
    await recorder()
      .getByText(/Kills\s*1/)
      .waitFor()
    await recorder().getByRole('button', { name: 'Clip last 30s' }).dblclick()
    await recorder()
      .getByRole('button', { name: /^Clipped \d+s$/ })
      .waitFor()
    const overlay = await app.waitForOverlay('clipped')
    await overlay.getByText(/^Clipped the last \d+ seconds$/).waitFor()
    // There is never more than one message on top of the game.
    await expect.poll(() => greeting.isClosed()).toBe(true)
    await overlay.close()

    await setFocus(true)
    await recorder().getByRole('button', { name: 'Clip last 30s' }).click()
    await recorder()
      .getByRole('button', { name: /^Clipped/ })
      .waitFor()
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
    await recorder()
      .getByText(/Clips\s*2/)
      .waitFor()
    await app.page.getByText('Saved “Double kill”').waitFor()
    // The double click has only made one clip.
    expect((await app.state()).recorder).toMatchObject({ events: { bookmark: 2 } })
    await app.page.getByRole('button', { name: 'Open', exact: true }).click()
    await app.page.getByRole('heading', { name: 'Double kill' }).waitFor()
  })

  it('leaves the game alone once the player has stopped the recording', async () => {
    await app.open()
    await openGame()
    const overlay = await app.waitForOverlay()
    await overlay.getByText('Recording VALORANT').waitFor()
    await overlay.getByText('Press F8 to save a clip').waitFor()
    const isOnTop = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .filter((window) => !window.isFocusable())
        .map((window) => window.isAlwaysOnTop()),
    )
    expect(isOnTop).toEqual([true])
    await recorder()
      .getByText(/Kills\s*1/)
      .waitFor()
    await recorder().getByRole('button', { name: 'Stop recording' }).click()
    await recorder().getByText('Recording stopped').waitFor()
    await expect.poll(async () => (await app.state()).videos.length).toBeGreaterThan(0)

    await recorder().getByRole('button', { name: 'Start recording' }).click()
    await recorder().getByRole('button', { name: 'Stop recording' }).waitFor()
    // The overlay is only there for a few seconds, and only when the game is launched.
    await expect.poll(() => overlay.isClosed()).toBe(true)
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
  })

  it('finishes the recording when the app is closed, and mends it after a crash', async () => {
    await app.open()
    await openGame()
    await recorder()
      .getByText(/Kills\s*1/)
      .waitFor()
    await app.close()
    await closeGame()

    await app.open()
    const videos = async () => (await app.state()).videos.filter((v) => v.kind === 'recording')
    expect(kinds((await videos())[0].events)).toContain('kill')
  })
})
