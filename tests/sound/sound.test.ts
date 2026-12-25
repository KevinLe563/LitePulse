import { type ChildProcess, spawn } from 'node:child_process'
import { copyFile, cp, readFile } from 'node:fs/promises'
import { cpus } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterEach, expect, it } from 'vitest'
import { GAMES } from '../../src/shared/games.ts'
import type { Settings } from '../../src/shared/settings.ts'
import { TestApp } from '../e2e/testApp.ts'
import { findSignals, type Signal } from '../support/signals.ts'

/** Sound that is further from its picture than this is noticeable. In seconds. */
const MAX_ERROR = 0.025
/** The first and the last moment of a recording may be silent. In seconds. */
const EDGE = 2

let app: TestApp
let name: string
let load: ChildProcess[] = []
afterEach(async () => {
  for (const process of load) process.kill()
  load = []
  await app.close()
  console.log(await readFile(app.logFile, 'utf8'))
  await cp(app.libraryFolder, join('test-results', name), { recursive: true })
  await app.remove()
})

interface Session extends Pick<Settings, 'captureMethod' | 'fps'> {
  /** How many other programs each keep a core of the processor busy. */
  load?: number
}

it.each<Session>([
  { captureMethod: 'window', fps: 30 },
  { captureMethod: 'window', fps: 60 },
  { captureMethod: 'window', fps: 120 },
  { captureMethod: 'screen', fps: 30 },
  { captureMethod: 'screen', fps: 60 },
  { captureMethod: 'screen', fps: 60, load: cpus().length - 1 },
])('records the sound in step with the picture: %o', async (session) => {
  const { captureMethod, fps } = session
  name = `${captureMethod} ${fps}${session.load ? ' with load' : ''}`
  app = await TestApp.create({ captureMethod, fps, maxHeight: 720, quality: 'small' })
  app.findsRealGames = true
  await app.open()
  const recorder = app.page.getByRole('region', { name: 'Recorder' })
  await recorder.getByText('Waiting for VALORANT').waitFor()
  load = Array.from({ length: session.load ?? 0 }, () =>
    spawn(process.execPath, ['-e', 'for (;;) {}']),
  )

  await recordSignals(fps, session.load ? 0.5 : 0.2)
})

it('leaves out an app, and hears the others in step with the picture', async () => {
  name = 'left out'
  app = await TestApp.create({ captureMethod: 'window', maxHeight: 720, quality: 'small' })
  app.findsRealGames = true
  await app.open()
  // These last until the end of the test.
  load = await Promise.all([openPlayer('Spotify.exe', 2000), openPlayer('Discord.exe', 2800)])
  await leaveOut('Spotify')
  await expect.poll(async () => (await app.savedSettings()).leftOutApps).toEqual(['spotify'])

  const file = await recordSignals(60, 0.2)
  const sound = await readSound(file, 0)
  const [music, chat] = [2000, 2800].map((frequency) => loudnessOf(sound, frequency))
  console.log(`Spotify: ${music.toFixed(5)}, Discord: ${chat.toFixed(5)}`)
  expect(music).toBeLessThan(0.001)
  // It is as loud as it was played.
  expect(chat).toBeGreaterThan(0.008)
  expect(chat).toBeLessThan(0.012)
  expect((await app.state()).soundProblems).toEqual({})
})

it('leaves out the game, and hears the other apps', async () => {
  name = 'no game'
  app = await TestApp.create({ captureMethod: 'window', maxHeight: 720, quality: 'small' })
  app.findsRealGames = true
  await app.open()
  load = await Promise.all([openPlayer('Spotify.exe', 2000), openPlayer('Discord.exe', 2800)])
  await leaveOut('Game')
  await expect.poll(async () => (await app.savedSettings()).recordGameSound).toBe(false)

  // Shorter ones aren't kept.
  await playSignals(25)
  await app.page.getByRole('region', { name: 'Recorder' }).getByText('Waiting for').waitFor()
  const { videos, soundProblems } = await app.state()
  const sound = await readSound(join(app.libraryFolder, videos[0].file), 0)
  const [game, music, chat] = [GAME_HUM, 2000, 2800].map((tone) => loudnessOf(sound, tone))
  console.log(`Game: ${game.toFixed(5)}, Spotify: ${music.toFixed(5)}, Discord: ${chat.toFixed(5)}`)
  expect(game).toBeLessThan(0.001)
  for (const loudness of [music, chat]) {
    expect(loudness).toBeGreaterThan(0.008)
    expect(loudness).toBeLessThan(0.012)
  }
  // The signals of the game would be ten times as loud as the other two together.
  const loudest = sound.subarray(EDGE * SOUND_RATE).reduce((a, b) => Math.max(a, Math.abs(b)), 0)
  expect(loudest / 32_768).toBeLessThan(0.04)
  expect(soundProblems).toEqual({})
})

/** Turns off one of the audio sources, all of which have an icon. */
async function leaveOut(source: string): Promise<void> {
  const { page } = app
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Video & audio' }).click()
  const sources = page.getByRole('region', { name: 'Audio sources' })
  for (const app of ['Discord', 'Spotify']) {
    await sources.getByRole('checkbox', { name: app }).waitFor()
    const icon = sources.locator('label', { hasText: app }).locator('img')
    const width = () => icon.evaluate((image: HTMLImageElement) => image.naturalWidth)
    await expect.poll(width).toBeGreaterThan(0)
  }
  await sources.getByRole('checkbox', { name: source }).click()
  await sources.scrollIntoViewIfNeeded()
  await page.screenshot({ path: join('test-results', `${name}.png`) })
}

/** Another app, which plays a tone for as long as it is open. */
async function openPlayer(program: string, frequency: number): Promise<ChildProcess> {
  const file = join(app.folder, program)
  await copyFile('vendor/signals.exe', file)
  return spawn(file, ['300', `${frequency}`], { stdio: 'inherit' })
}

/** How loud a tone is, going by the usual second. */
function loudnessOf(sound: Int16Array, frequency: number): number {
  const seconds: number[] = []
  for (let start = EDGE * SOUND_RATE; start + SOUND_RATE < sound.length; start += SOUND_RATE) {
    let [x, y] = [0, 0]
    for (let i = 0; i < SOUND_RATE; i++) {
      const angle = (2 * Math.PI * frequency * i) / SOUND_RATE
      x += sound[start + i] * Math.cos(angle)
      y += sound[start + i] * Math.sin(angle)
    }
    seconds.push((2 * Math.hypot(x, y)) / SOUND_RATE / 32_768)
  }
  return seconds.toSorted((a, b) => a - b)[Math.floor(seconds.length / 2)]
}

/**
 * Records the pretend game, and checks that its sound is in step with the picture and has no
 * gaps. Returns the file.
 */
async function recordSignals(fps: number, mostWrong: number): Promise<string> {
  const recorder = app.page.getByRole('region', { name: 'Recorder' })
  const { signals: played, endedAt } = await playSignals(25)
  await recorder.getByText('Waiting for VALORANT').waitFor()
  const [recording] = (await app.state()).videos
  const { createdAt, duration } = recording
  const file = join(app.libraryFolder, recording.file)
  // It takes a moment until the app notices that the game is gone.
  const end = Math.min(duration, endedAt - createdAt / 1000)
  const isInside = (time: number) => time > EDGE && time < end - EDGE

  const found = await findSignals(app.ffmpeg, file)
  const errors = played
    .map(({ shownAt, delay }) => ({ time: shownAt - createdAt / 1000, delay }))
    .filter(({ time }) => isInside(time))
    .map(({ time, delay }) => {
      const signal = found.find((signal) => Math.abs(signal.time - time) < 0.5)
      return signal ? errorOf(signal, delay, fps) : Number.NaN
    })
  console.log(`${name}: ${errors.map((error) => (1000 * error).toFixed(1)).join(', ')} ms`)
  expect(errors.length).toBeGreaterThan(9)
  // GitHub's computers show some pictures late, above all when other programs are busy.
  const wrong = errors.filter((error) => !(Math.abs(error) < MAX_ERROR))
  expect(wrong.length / errors.length).toBeLessThan(mostWrong)

  // There is a quiet hum between the signals.
  const hum = ['-vn', '-af', 'silencedetect=noise=-55dB:duration=0.004']
  const log = await app.ffmpeg.run(['-i', file, ...hum, '-f', 'null', '-'])
  const gaps = [...log.matchAll(/silence_start: ([\d.]+)/g)].map(([, time]) => Number(time))
  expect(gaps.filter(isInside)).toEqual([])
  return file
}

it('plays a sound of its own when the player clips something', async () => {
  name = 'clip'
  app = await TestApp.create({ captureMethod: 'window', maxHeight: 720, quality: 'small' })
  app.findsRealGames = true
  await app.open()
  const recorder = app.page.getByRole('region', { name: 'Recorder' })
  await recorder.getByText('Waiting for VALORANT').waitFor()

  const game = playSignals(15)
  await recorder.getByRole('button', { name: 'Clip last 30s' }).waitFor()
  await sleep(4000)
  const pressedAt = Date.now()
  await app.page.evaluate(() => window.litepulse.call('clipNow'))
  await game
  await recorder.getByText('Waiting for VALORANT').waitFor()

  const { videos } = await app.state()
  const [recording] = videos.filter((video) => video.kind === 'recording')
  const [clip] = videos.filter((video) => video.kind === 'clip')
  const [whole, own, chime] = await Promise.all(
    [recording, clip]
      .map(({ file }) => join(app.libraryFolder, file))
      .concat('resources/clip.wav')
      .map(readSound),
  )
  const { time, likeness } = findSound(whole, chime)
  const [noticed] = recording.events.filter((event) => event.kind === 'bookmark')
  const [reaction, delay] = [noticed.time, time].map(
    (time) => time - (pressedAt - recording.createdAt) / 1000,
  )
  console.log(`Clipped after ${1000 * reaction} ms, heard after ${1000 * delay} ms: ${likeness}`)
  expect(likeness).toBeGreaterThan(0.5)
  expect(delay).toBeGreaterThan(0)
  expect(delay).toBeLessThan(0.5)
  // The clip ends when the player presses the button.
  expect(findSound(own, chime).likeness).toBeLessThan(0.4)
})

const SOUND_RATE = 8000
/** What the pretend game plays between its signals, in Hz. */
const GAME_HUM = 480

async function readSound(file: string, index: number): Promise<Int16Array> {
  const output = join(app.folder, `sound-${index}.pcm`)
  const format = ['-vn', '-ac', '1', '-ar', `${SOUND_RATE}`, '-f', 's16le', output]
  await app.ffmpeg.run(['-i', file, ...format])
  const { buffer } = new Uint8Array(await readFile(output))
  return new Int16Array(buffer)
}

/** Finds where a sound is most like another one, and how much on a scale from 0 to 1. */
function findSound(sound: Int16Array, wanted: Int16Array): { time: number; likeness: number } {
  const best = { time: 0, likeness: 0 }
  const loudness = Math.sqrt(wanted.reduce((sum, value) => sum + value ** 2, 0))
  for (let start = 0; start + wanted.length <= sound.length; start++) {
    let [product, power] = [0, 1]
    for (let i = 0; i < wanted.length; i++) {
      product += sound[start + i] * wanted[i]
      power += sound[start + i] ** 2
    }
    const likeness = Math.abs(product) / (loudness * Math.sqrt(power))
    if (likeness > best.likeness) Object.assign(best, { time: start / SOUND_RATE, likeness })
  }
  return best
}

/** How far the sound is from the picture, in seconds. This is negative if it comes too early. */
function errorOf(signal: Signal, delay: number, fps: number): number {
  const error = signal.delay - delay
  // GitHub's computers are too slow for some of the frames, and then the picture comes late.
  const missing = Math.max(0, signal.gap - 1 / fps)
  return error < 0 ? Math.min(0, error + missing) : error
}

/** Opens the pretend game for some seconds. Returns what the player has seen and heard. */
async function playSignals(seconds: number) {
  const program = join(app.folder, GAMES.valorant.process)
  await copyFile('vendor/signals.exe', program)
  const game = spawn(program, [`${seconds}`], { stdio: ['ignore', 'pipe', 'inherit'] })
  /** When a flash was shown, in seconds since 1970, and how much later its tone was played. */
  const signals: { shownAt: number; delay: number }[] = []
  for await (const line of createInterface(game.stdout)) {
    const [shown, heard] = line.split(' ').map(Number)
    signals.push({ shownAt: Date.now() / 1000, delay: heard - shown })
  }
  return { signals, endedAt: Date.now() / 1000 }
}
