import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { cp, mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { afterEach, expect, it } from 'vitest'
import { captureArgs } from '../../src/main/ffmpeg/capture.ts'
import { SOFTWARE_ENCODER } from '../../src/main/ffmpeg/encoders.ts'
import { Ffmpeg } from '../../src/main/ffmpeg/ffmpeg.ts'
import { findRows } from '../../src/main/games/valorant/killFeed.ts'
import { DEFAULT_GAME_SETTINGS, type Settings } from '../../src/shared/settings.ts'
import { TestApp } from '../e2e/testApp.ts'
import { AimlabsHistory } from '../support/aimlabsHistory.ts'
import { CounterStrike } from '../support/counterStrike.ts'
import { usualGap } from '../support/ffmpeg.ts'
import { PATIENCE } from '../support/patience.ts'
import { addPlace, addSteamGame } from '../support/steam.ts'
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

/** How many pictures of a recording these tests look at in a second. */
const RATE = 20

/** Part of the picture from some point of a video on, `amount` times and in another size. */
async function readPictures(
  file: string,
  start: number,
  amount: number,
  crop: string,
  size: string,
) {
  const pictures = join(app.folder, 'pictures.rgb')
  // A recording only has a picture where something has changed.
  const filters = `fps=${RATE},crop=${crop},scale=${size}:flags=area,format=rgb24`
  const output = ['-ss', `${start}`, '-frames:v', `${amount}`, '-f', 'rawvideo', '-y', pictures]
  await app.ffmpeg.run(['-i', file, '-an', '-vf', filters, ...output])
  return readFile(pictures)
}

/** Finds the row that comes into the kill feed around some time. Tells how much later it does. */
async function findNewRow(file: string, time: number): Promise<number> {
  const [width, height] = [960, 360]
  const view = 'iw/2:ih/3:iw/2:ih*0.055'
  const pictures = await readPictures(file, time - 1, 2 * RATE, view, `${width}:${height}`)
  const size = width * height * 3
  const rows = Array.from({ length: pictures.length / size }, (_, i) => {
    const data = pictures.subarray(i * size, (i + 1) * size)
    return findRows({ width, height, data }).length
  })
  return rows.findIndex((amount) => amount > rows[0]) / RATE - 1
}

/** The average color at the place of the overlay, five seconds after the start of a video. */
async function colorUnderOverlay(file: string): Promise<number[]> {
  return [...(await readPictures(file, 5, 1, 'iw*0.12:ih*0.06:iw*0.865:ih*0.918', '1:1'))]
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
      // The app looks about five times a second, and takes the time halfway between two looks.
      expect(Math.abs(await findNewRow(file, time))).toBeLessThan(0.25)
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

it('leaves out black bars, but nothing of the game', async () => {
  results = join('test-results', 'black bars')
  const games = { valorant: { ...DEFAULT_GAME_SETTINGS.valorant, cropSides: true } }
  const settings = { captureMethod: 'window', maxHeight: 720, fps: 60, quality: 'small' } as const
  app = await TestApp.create({ games, ...settings })
  game = await PretendGame.create(app.folder, 45, [])
  await app.open()
  const recorder = app.page.getByRole('region', { name: 'Recorder' })
  // A 16:9 picture in a window this wide has bars of 427 pixels on both sides.
  game.open(600)
  await recorder.getByRole('button', { name: 'Stop recording' }).waitFor()
  await setTimeout(10_000)
  // That is what can happen when the player goes to another window for a moment.
  game.resize(1280, 720)
  await setTimeout(3000)
  game.resize(1920, 600)
  await setTimeout(12_000)
  await game.close()
  await recorder.getByText('Waiting for VALORANT').waitFor()

  const { videos } = await app.state()
  expect(videos).toHaveLength(1)
  const [recording] = videos
  expect(recording.duration).toBeGreaterThan(20)
  const file = join(app.libraryFolder, recording.file)
  const { width, height } = await app.ffmpeg.probe(file)
  expect([width, height]).toEqual([1066, 600])
  // It has the same colors at the edges as the game.
  for (const time of [5, 18])
    for (const edge of ['iw*0.03:ih:0:0', 'iw*0.03:ih:iw*0.97:0']) {
      const [recorded, played] = await Promise.all(
        [file, game.match].map((it) => readPictures(it, time, 1, edge, '1:4')),
      )
      console.log(`At the edge: ${[...recorded]}, in the game: ${[...played]}`)
      for (const [i, value] of recorded.entries())
        expect(Math.abs(value - played[i])).toBeLessThan(40)
    }

  // The same for the screen, which can't be made wide enough here.
  const screen = { width: 1920, height: 1080 }
  const middle = join(app.folder, 'middle.mp4')
  const capture = { width: 1440, height: 1080 }
  const args = captureArgs({
    source: { method: 'screen', output: 0, screen, sides: 240, whole: screen, capture },
    ...{ scaler: 'cpu', encoder: SOFTWARE_ENCODER, fps: 30, quality: 'small', file: middle },
    ...{ view: { left: 0, top: 0, height: 0.1 }, looksPerSecond: 1 },
  })
  const pipe = join(app.folder, 'looks.raw')
  // Nobody reads the pipes here, so the looks and the clock go elsewhere.
  const graph = args[args.indexOf('-filter_complex') + 1]
  const plain = graph.replace(/,metadata=print:[^,]*direct=1:enable='[^']*'/, '')
  const command = args.map((arg) => (arg === graph ? plain : arg === 'pipe:1' ? pipe : arg))
  command.splice(command.indexOf('[video]') + 1, 0, '-t', '2')
  command.splice(command.indexOf('[feed]') + 1, 0, '-frames:v', '1')
  // Only the one of the app can do without a graphics card on GitHub's computers.
  const installed = process.env.LITEPULSE_APP
  const resources = installed && join(dirname(installed), 'resources', 'ffmpeg', 'ffmpeg.exe')
  await (resources ? new Ffmpeg(resources) : app.ffmpeg).run(command)
  expect(await app.ffmpeg.probe(middle)).toMatchObject(capture)
})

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

// This changes where Windows believes Steam to be, which nobody wants on a real computer.
it.skipIf(!process.env.CI)('hears from Counter-Strike 2, wherever Steam has put it', async () => {
  results = join('test-results', 'Counter-Strike 2')
  const games = { cs2: DEFAULT_GAME_SETTINGS.cs2 }
  app = await TestApp.create({ games, maxHeight: 720, fps: 30, quality: 'small' })
  const steam = join(app.folder, 'Steam')
  const place = join(app.folder, 'Zoë’s games')
  await addPlace(steam, place)
  const folder = await addSteamGame(place, 730, 'Counter-Strike Global Offensive')
  const configs = join(folder, 'game', 'csgo', 'cfg')
  await mkdir(configs, { recursive: true })
  const key = ['HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath']
  spawnSync('reg', ['add', ...key, '/d', steam.replaceAll('\\', '/'), '/f'])
  try {
    game = await PretendGame.create(app.folder, 60, [], 'cs2')
    await app.open()
    const recorder = app.page.getByRole('region', { name: 'Recorder' })
    await recorder.getByText('Waiting for Counter-Strike 2').waitFor()
    const config = join(configs, 'gamestate_integration_litepulse.cfg')
    await expect.poll(() => existsSync(config)).toBe(true)

    const match = await CounterStrike.start(config)
    const playAndStop = async () => {
      await recorder.getByText(/Kills\s*0/).waitFor()
      await match.join()
      await match.kill()
      await recorder.getByText(/Kills\s*1/).waitFor()
      await recorder.getByRole('button', { name: 'Stop recording' }).click()
    }
    game.open()
    await playAndStop()
    // This one starts while the last one is still being saved.
    await recorder.getByRole('button', { name: 'Start recording' }).click()
    await playAndStop()
    await game.close()
    await recorder.getByText('Waiting for Counter-Strike 2').waitFor()

    const { videos } = await app.state()
    const events = videos.flatMap((video) => (video.kind === 'recording' ? [video.events] : []))
    expect(events).toMatchObject([[{ kind: 'kill' }], [{ kind: 'kill' }]])
  } finally {
    spawnSync('reg', ['delete', ...key, '/f'])
  }
})
