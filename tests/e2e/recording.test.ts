import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GAME_IDS, type GameId } from '../../src/shared/games.ts'
import { DEFAULT_GAME_SETTINGS } from '../../src/shared/settings.ts'
import { hasFfmpeg, makeMatch, makeRounds } from '../support/ffmpeg.ts'
import { LeagueServer, PLAYER } from '../support/leagueServer.ts'
import { PATIENCE } from '../support/patience.ts'
import { TestApp } from './testApp.ts'

describe.skipIf(!hasFfmpeg)('recording a game', () => {
  let app: TestApp
  let match: string
  beforeEach(async () => {
    const games = Object.fromEntries(GAME_IDS.map((game) => [game, DEFAULT_GAME_SETTINGS]))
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

  it('leaves the game alone once the player has stopped the recording', async () => {
    await app.open()
    await openGame()
    const overlay = await app.waitForOverlay()
    await overlay.getByText('Recording VALORANT').waitFor()
    await overlay.getByText('Press F8 to save a clip').waitFor()
    const [{ canFocus, isOnTop }] = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .filter((window) => window.webContents.getURL().includes('overlay.html'))
        .map((window) => ({ canFocus: window.isFocusable(), isOnTop: window.isAlwaysOnTop() })),
    )
    expect([canFocus, isOnTop]).toEqual([false, true])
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
