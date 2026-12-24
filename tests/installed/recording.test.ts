import { existsSync } from 'node:fs'
import { cp, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { afterEach, expect, it } from 'vitest'
import { findRows } from '../../src/main/games/valorant/killFeed.ts'
import { DEFAULT_GAME_SETTINGS, type Settings } from '../../src/shared/settings.ts'
import { TestApp } from '../e2e/testApp.ts'
import { AimlabsHistory } from '../support/aimlabsHistory.ts'
import { usualGap } from '../support/ffmpeg.ts'
import { PATIENCE } from '../support/patience.ts'
import { PretendGame } from './pretendGame.ts'

/**
 * These are the only tests of how the app finds a game and captures it, because neither
 * exists outside of Windows.
 */

let app: TestApp
let game: PretendGame | undefined
let history: AimlabsHistory | undefined
/** What was recorded goes here, together with pictures of the screen, for looking at them. */
let results: string
afterEach(async () => {
  await game?.close()
  history?.close()
  history = undefined
  await app.close()
  console.log(await readFile(app.logFile, 'utf8'))
  await cp(app.libraryFolder, results, { recursive: true })
  await app.remove()
})

async function takePicture(name: string): Promise<void> {
  await mkdir(results, { recursive: true })
  const screen = ['-f', 'gdigrab', '-i', 'desktop', '-frames:v', '1']
  await app.ffmpeg.run([...screen, join(results, `${name}.png`)])
}

/** Part of the picture at some point of a video, in another size. */
async function readPicture(file: string, time: number, crop: string, size: string) {
  const picture = join(app.folder, 'picture.rgb')
  // A recording only has a picture where something has changed.
  const filters = `fps=20,crop=${crop},scale=${size}:flags=area,format=rgb24`
  const output = ['-ss', `${time}`, '-frames:v', '1', '-f', 'rawvideo', '-y', picture]
  await app.ffmpeg.run(['-i', file, '-an', '-vf', filters, ...output])
  return readFile(picture)
}

/** How many rows about the player there are in the kill feed at some point of a recording. */
async function countRows(file: string, time: number): Promise<number> {
  const [width, height] = [960, 360]
  const data = await readPicture(file, time, 'iw/2:ih/3:iw/2:ih*0.055', `${width}:${height}`)
  return findRows({ width, height, data }).filter((row) => row.own).length
}

/** The average color at the place of the overlay, five seconds after the start of a video. */
async function colorUnderOverlay(file: string): Promise<number[]> {
  return [...(await readPicture(file, 5, 'iw*0.12:ih*0.06:iw*0.865:ih*0.918', '1:1'))]
}

it.each<[Settings['captureMethod'], Settings['maxHeight']]>([
  ['window', 720],
  ['screen', 720],
  ['screen', 1080],
])(
  'finds the game, records the %s in %ip and spots what happens',
  async (captureMethod, maxHeight) => {
    results = join('test-results', `${captureMethod} ${maxHeight}`)
    app = await TestApp.create({ captureMethod, maxHeight, fps: 30, quality: 'small' })
    game = await PretendGame.create(app.folder, 45, [
      { at: 10, killer: 'me', victim: 'enemy' },
      { at: 13, killer: 'me', victim: 'enemy', headshot: true, names: [90, 130] },
      { at: 22, killer: 'enemy', victim: 'me' },
    ])
    await app.open()
    const recorder = app.page.getByRole('region', { name: 'Recorder' })
    await recorder.getByText('Waiting for VALORANT').waitFor()

    game.open()
    const overlay = await app.waitForOverlay()
    await overlay.getByText('Recording VALORANT').waitFor()
    // The computers of GitHub have no sound card.
    if (process.env.CI) await recorder.getByText("Can't record computer audio").waitFor()

    await recorder.getByText(/Deaths\s*1/).waitFor({ timeout: 60_000 * PATIENCE })
    await game.close()
    await recorder.getByText('Waiting for VALORANT').waitFor()

    const { videos, encoder } = await app.state()
    const [recording] = videos.filter((video) => video.kind === 'recording')
    const [clip] = videos.filter((video) => video.kind === 'clip')
    expect(recording.events.map((event) => event.kind)).toEqual(['kill', 'kill', 'death'])
    expect(recording.events[1].headshot).toBe(true)
    const file = join(app.libraryFolder, recording.file)
    for (const { time } of recording.events) {
      // The app looks five times a second, or a bit less often on a slow computer. The time that
      // it finds is halfway between two looks.
      expect(await countRows(file, time + 0.25)).toBe((await countRows(file, time - 0.5)) + 1)
    }
    // Nothing of the overlay is in the recording, even if that has the whole screen. It would
    // make a difference of almost 70, and things that move in the game make one of up to 25.
    const [recorded, played] = await Promise.all([file, game.match].map(colorUnderOverlay))
    console.log(`Under the overlay: ${recorded}, in the game: ${played}`)
    for (const [i, value] of recorded.entries())
      expect(Math.abs(value - played[i])).toBeLessThan(40)
    const { duration, width, height } = await app.ffmpeg.probe(file)
    expect([width, height]).toEqual([(maxHeight * 16) / 9, maxHeight])
    expect(duration).toBeCloseTo(recording.duration, 1)
    console.log(`Recorded ${duration} seconds with ${encoder?.name}`)

    // Windows can refuse to delete a file that is open, and the editor has it open.
    const { page } = app
    await page.getByRole('listitem').getByText('Double kill').click()
    await page.waitForFunction(() => (document.querySelector('video')?.readyState ?? 0) > 1)
    await page.keyboard.press('f')
    await page.waitForFunction(() => document.fullscreenElement)
    await takePicture('full screen')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'More for Double kill' }).click()
    await page.getByRole('button', { name: 'Delete', exact: true }).click()
    await page.getByText('Moved “Double kill” to the Recycle Bin').waitFor()
    expect(existsSync(join(app.libraryFolder, clip.file))).toBe(false)
  },
)

it('finds the tasks in Aimlabs, and loses no frames although it rarely looks', async () => {
  results = join('test-results', 'Aimlabs')
  const games = { aimlabs: DEFAULT_GAME_SETTINGS.aimlabs }
  const quality = { maxHeight: 720, fps: 30, quality: 'small' } as const
  app = await TestApp.create({ games, captureMethod: 'screen', ...quality })
  app.home = join(app.folder, 'Zoë')
  history = new AimlabsHistory(app.home)
  game = await PretendGame.create(app.folder, 45, [], 'aimlabs')
  await app.open()
  const recorder = app.page.getByRole('region', { name: 'Recorder' })
  await recorder.getByText('Waiting for Aimlabs').waitFor()

  game.open()
  await recorder.getByText(/Tasks\s*0/).waitFor()
  await setTimeout(22_000)
  const write = (time: number) => new Date(time).toISOString()
  history.add('gridshot', write(Date.now() - 15_000), write(Date.now()))
  await recorder.getByText(/Tasks\s*1/).waitFor()
  await game.close()
  await recorder.getByText('Waiting for Aimlabs').waitFor()

  const [recording] = (await app.state()).videos
  expect(recording.events).toMatchObject([{ kind: 'task', name: 'Gridshot' }])
  const gap = await usualGap(app.ffmpeg, join(app.libraryFolder, recording.file), 1)
  expect(gap).toBeLessThan(0.08)
})
