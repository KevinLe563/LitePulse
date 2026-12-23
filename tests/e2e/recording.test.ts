import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { hasFfmpeg, makeMatch } from '../support/ffmpeg.ts'
import { TestApp } from './testApp.ts'

describe.skipIf(!hasFfmpeg)('recording a game', () => {
  let app: TestApp
  let match: string
  beforeEach(async () => {
    app = await TestApp.create({ recordSound: false, quality: 'small' })
    match = join(app.folder, 'match.mp4')
    await makeMatch(match, 40, [
      { at: 3, killer: 'me', victim: 'enemy' },
      { at: 6, killer: 'me', victim: 'enemy', headshot: true, names: [90, 130] },
      { at: 13, killer: 'enemy', victim: 'me' },
    ])
  })
  afterEach(() => app.remove())

  const openGame = () => writeFile(app.gameFile, match)
  const closeGame = () => rm(app.gameFile)
  const recorder = () => app.page.getByRole('region', { name: 'Recorder' })
  const kinds = (events: Array<{ kind: string }>) => events.map((event) => event.kind)

  it('starts with the game, counts and clips along, and stops with the game', async () => {
    await app.open()
    await recorder().getByText('Waiting for VALORANT').waitFor()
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
    await recorder().getByText('Waiting for VALORANT').waitFor()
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
