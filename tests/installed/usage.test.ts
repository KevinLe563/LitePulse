import { execFile } from 'node:child_process'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { promisify } from 'node:util'
import { afterEach, expect, it } from 'vitest'
import { TestApp } from '../e2e/testApp.ts'
import { PATIENCE } from '../support/patience.ts'
import { PretendGame } from './pretendGame.ts'

interface Usage {
  name: string
  command: string
  /** Processor time, in percent of one core. */
  cpu: number
  /** Megabytes that no other program shares. */
  memory: number
}

let app: TestApp
let game: PretendGame | undefined
afterEach(async () => {
  await game?.close()
  await app.remove()
})

/** The game needs the computer more than LitePulse does. */
it('uses little of the processor and the memory', async () => {
  app = await TestApp.create({ showOverlay: false })
  game = await PretendGame.create(app.folder, 60, [
    { at: 12, killer: 'me', victim: 'enemy' },
    { at: 20, killer: 'enemy', victim: 'me' },
    { at: 28, killer: 'me', victim: 'enemy' },
  ])
  await app.launch('--hidden')
  // First of all, the app finds out what the graphics card can do.
  const log = () => readFile(app.logFile, 'utf8').catch(() => '')
  await expect.poll(log, { timeout: 60_000 * PATIENCE }).toContain('Scaler:')
  await expect.poll(log, { timeout: 60_000 * PATIENCE }).toContain('Encoder:')
  await setTimeout(3000)
  const waiting = await measure('Waiting for a game', 10)

  game.open()
  const videos = async () =>
    (await readdir(app.libraryFolder, { recursive: true })).filter((it) => it.endsWith('.mp4'))
  await expect.poll(videos, { timeout: 30_000 * PATIENCE }).toHaveLength(1)
  await setTimeout(5000)
  const recording = await measure('Recording', 20)
  await saveProfile(10)

  expect(waiting.cpu).toBeLessThan(5)
  expect(recording.cpu).toBeLessThan(30)
  expect(recording.memory).toBeLessThan(600)
})

/**
 * Measures the app without FFmpeg. On a computer without a graphics card, most of what
 * FFmpeg does is to stand in for one, so that is only printed.
 */
async function measure(title: string, seconds: number): Promise<Pick<Usage, 'cpu' | 'memory'>> {
  const script = join(import.meta.dirname, 'usage.ps1')
  const processId = await app.evaluate(() => process.pid)
  const args = ['-NoProfile', '-File', script, `${processId}`, `${seconds}`]
  const { stdout } = await promisify(execFile)('pwsh', args)
  const programs: Usage[] = JSON.parse(stdout)

  const lines = programs.map(({ name, command, cpu, memory }) => {
    const part = command.match(/(?<=--utility-sub-type=)\S+|(?<=--type=)(?!utility)\S+/)
    return `${part ?? name}: ${cpu.toFixed(1)} % of a core, ${memory.toFixed(0)} MB`
  })
  const own = programs.filter(({ name }) => name !== 'ffmpeg')
  const total = (key: 'cpu' | 'memory') => own.reduce((sum, program) => sum + program[key], 0)
  const usage = { cpu: total('cpu'), memory: total('memory') }
  const sum = `Without FFmpeg: ${usage.cpu.toFixed(1)} % of a core, ${usage.memory.toFixed(0)} MB`
  console.log([title, ...lines, sum].join('\n'))
  return usage
}

/** Saves what the app is busy with. The developer tools of Chrome can open that file. */
async function saveProfile(seconds: number): Promise<void> {
  const profile = await app.evaluate(async (_electron, duration) => {
    const { Session } = process.getBuiltinModule('node:inspector/promises')
    const { setTimeout } = process.getBuiltinModule('node:timers/promises')
    const session = new Session()
    session.connect()
    await session.post('Profiler.enable')
    await session.post('Profiler.start')
    await setTimeout(duration)
    return (await session.post('Profiler.stop')).profile
  }, seconds * 1000)
  await mkdir('test-results', { recursive: true })
  await writeFile('test-results/recording.cpuprofile', JSON.stringify(profile))
}
