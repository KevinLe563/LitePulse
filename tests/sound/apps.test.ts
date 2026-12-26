import { type ChildProcess, spawn } from 'node:child_process'
import { copyFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as sleep } from 'node:timers/promises'
import { Worker } from 'node:worker_threads'
import koffi from 'koffi'
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import { now } from '../../src/main/clock.ts'
import { AUDIO_CHANNELS, AUDIO_RATE } from '../../src/main/ffmpeg/capture.ts'
import type { SoundDevices } from '../../src/main/recording/computerSound.ts'
import { loadAudioApi } from '../../src/main/windows/audioApi.ts'
import { createIdleTimer } from '../../src/main/windows/idleTime.ts'
import { createProcessList } from '../../src/main/windows/processes.ts'
import { createSoundDevices } from '../../src/main/windows/soundDevices.ts'

/** Tones are louder than this, and the hum between them is not. */
const LOUD = 3000
const SECONDS = 15

// Koffi knows types by their names, so this can only be done once.
let devices: SoundDevices
beforeAll(() => {
  // Electron does this by itself.
  koffi.load('ole32.dll').func('int32_t __stdcall CoInitializeEx(void *reserved, uint32_t)')(
    null,
    0,
  )
  const worker = new URL('../../src/main/windows/appSoundWorker.ts', import.meta.url)
  const startWorker = () => new Worker(worker)
  devices = createSoundDevices(loadAudioApi(), createProcessList(), startWorker)
})

let folder: string
let programs: ChildProcess[]
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'litepulse-'))
  programs = []
})
afterEach(async () => {
  for (const program of programs) program.kill()
  await sleep(500)
  await rm(folder, { recursive: true, force: true, maxRetries: 5 })
})

async function play(name: string, seconds: number, ...options: string[]): Promise<ChildProcess> {
  const file = join(folder, name)
  await copyFile('vendor/signals.exe', file)
  const program = spawn(file, [`${seconds}`, ...options], { stdio: ['ignore', 'pipe', 'inherit'] })
  programs.push(program)
  return program
}

it('hears apps as completely and as exactly as the speakers, even when it is busy', async () => {
  // These go on for longer than the game.
  await Promise.all([
    play('Spotify.exe', 3 * SECONDS, '2000'),
    play('Discord.exe', 3 * SECONDS, '2800'),
  ])
  const game = await play('game.exe', SECONDS)
  const played: number[] = []
  if (game.stdout) {
    createInterface(game.stdout).on('line', (line) => played.push(Number(line.split(' ')[1])))
  }
  await sleep(1000)

  const pid = game.pid ?? 0
  const ids = [
    ...devices.find(0, { hearsGame: true, leftOut: [] }),
    ...devices.find(pid, { hearsGame: true, leftOut: ['spotify'] }),
  ]
  // The speakers, the game and Discord.
  expect(ids.length).toBe(3)
  const sources = []
  for (const id of ids) {
    sources.push({ id, device: await devices.open(id), tones: [0], gaps: [0], end: 0, length: 0 })
  }
  const start = now()
  while (game.exitCode === null) {
    for (const source of sources) {
      for (const { pcm, heardAt } of source.device.read()) {
        const gap = Math.abs(heardAt - source.end)
        if (source.end) source.gaps.push(gap)
        if (source.end && gap > 0.002)
          console.log(`${source.id}: ${gap} s, ${heardAt - start} s after the start`)
        const length = pcm.length / AUDIO_CHANNELS / AUDIO_RATE
        source.end = heardAt + length
        source.length += length
        const first = pcm.findIndex((value) => Math.abs(value) > LOUD)
        const time = heardAt + first / AUDIO_CHANNELS / AUDIO_RATE
        if (first >= 0 && time - source.tones[0] > 0.5) source.tones.unshift(time)
      }
    }
    // LitePulse is sometimes busy with something else, and can't take the sound.
    for (const end = now() + 0.15; now() < end; );
    await sleep(100)
  }
  const seconds = now() - start
  for (const { device } of sources) device.close()

  const [speakers, heardGame, discord] = sources.map((source) => {
    // The other app has no signals.
    const heard = source.tones.length > 1 ? played.slice(2, -2) : []
    const errors = heard.map((time) => {
      const distances = source.tones.map((tone) => tone - time)
      return 1000 * distances.toSorted((a, b) => Math.abs(a) - Math.abs(b))[0]
    })
    const longest = 1000 * Math.max(...source.gaps)
    console.log(
      `${source.id}: ${source.length.toFixed(2)} of ${seconds.toFixed(2)} s, longest gap ${longest.toFixed(1)} ms, ${errors.map((error) => error.toFixed(1)).join(', ')} ms`,
    )
    return { ...source, errors, longest }
  })
  expect(played.length).toBeGreaterThan(8)
  for (const { errors } of [speakers, heardGame]) {
    expect(errors.length).toBeGreaterThan(4)
    expect(errors.filter((error) => Math.abs(error) > 5)).toEqual([])
  }
  for (const { longest, length } of [heardGame, discord]) {
    expect(longest).toBeLessThan(2)
    expect(length).toBeGreaterThan(seconds - 1)
  }
})

it('knows when the player has used the mouse', async () => {
  const idleTime = createIdleTimer()
  const move = koffi
    .load('user32.dll')
    .func('void __stdcall mouse_event(uint32_t, int32_t, int32_t, uint32_t, uintptr_t)')
  move(1, 1, 1, 0, 0)
  await sleep(2500)
  const idle = idleTime()
  expect(idle).toBeGreaterThan(2)
  expect(idle).toBeLessThan(60)
  move(1, 1, 1, 0, 0)
  await sleep(100)
  expect(idleTime()).toBeLessThan(1)
})
