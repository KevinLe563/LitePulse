import { type ChildProcess, spawn } from 'node:child_process'
import { copyFile, cp, readFile } from 'node:fs/promises'
import { cpus } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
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
    .toSorted((a, b) => a - b)
  console.log(`${name}: ${errors.map((error) => (1000 * error).toFixed(1)).join(', ')} ms`)
  expect(errors.length).toBeGreaterThan(9)
  // GitHub's computers show some pictures late, above all when other programs are busy.
  const wrong = errors.filter((error) => !(Math.abs(error) < MAX_ERROR))
  expect(wrong.length / errors.length).toBeLessThan(session.load ? 0.5 : 0.2)

  // There is a quiet hum between the signals.
  const hum = ['-vn', '-af', 'silencedetect=noise=-55dB:duration=0.004']
  const log = await app.ffmpeg.run(['-i', file, ...hum, '-f', 'null', '-'])
  const gaps = [...log.matchAll(/silence_start: ([\d.]+)/g)].map(([, time]) => Number(time))
  expect(gaps.filter(isInside)).toEqual([])
})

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
