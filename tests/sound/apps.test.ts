import { spawn } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as sleep } from 'node:timers/promises'
import koffi from 'koffi'
import { expect, it } from 'vitest'
import { now } from '../../src/main/clock.ts'
import { AUDIO_CHANNELS, AUDIO_RATE } from '../../src/main/ffmpeg/capture.ts'
import { loadAudioApi } from '../../src/main/windows/audioApi.ts'
import { createProcessList } from '../../src/main/windows/processes.ts'
import { createSoundDevices } from '../../src/main/windows/soundDevices.ts'

/** Tones are louder than this, and the hum between them is not. */
const LOUD = 3000

it('hears an app at the same time as the speakers', async () => {
  // Electron does this by itself.
  koffi.load('ole32.dll').func('int32_t __stdcall CoInitializeEx(void *reserved, uint32_t)')(
    null,
    0,
  )
  const devices = createSoundDevices(loadAudioApi(), createProcessList())
  const folder = await mkdtemp(join(tmpdir(), 'litepulse-'))
  const program = join(folder, 'game.exe')
  await copyFile('vendor/signals.exe', program)
  const game = spawn(program, ['20'], { stdio: ['ignore', 'pipe', 'inherit'] })
  const played: number[] = []
  createInterface(game.stdout).on('line', (line) => played.push(Number(line.split(' ')[1])))
  await sleep(300)

  const sources = await Promise.all(
    [...devices.find(0, []), ...devices.find(game.pid ?? 0, ['nothing'])].map(async (id) => ({
      id,
      device: await devices.open(id),
      tones: [] as number[],
      packets: [] as number[][],
    })),
  )
  while (game.exitCode === null) {
    for (const { device, tones, packets } of sources) {
      for (const { pcm, heardAt } of device.read()) {
        packets.push([now(), heardAt, pcm.length / AUDIO_CHANNELS])
        const start = pcm.findIndex((value) => Math.abs(value) > LOUD)
        const time = heardAt + start / AUDIO_CHANNELS / AUDIO_RATE
        if (start >= 0 && time - (tones.at(-1) ?? 0) > 0.5) tones.push(time)
      }
    }
    await sleep(10)
  }
  for (const { device } of sources) device.close()
  await mkdir('test-results', { recursive: true })
  await writeFile('test-results/apps.json', JSON.stringify({ played, sources }))
  await rm(folder, { recursive: true, force: true, maxRetries: 5 })

  for (const { id, tones, packets } of sources) {
    const errors = played.map((time) => {
      const nearest = tones.toSorted((a, b) => Math.abs(a - time) - Math.abs(b - time))[0]
      return (1000 * (nearest - time)).toFixed(1)
    })
    console.log(`${id}: ${packets.length} packets, ${errors.join(', ')} ms`)
    const lines = packets.filter((_, i) => i < 12 || i % 100 === 0)
    for (const [read, heard, length] of lines) {
      const end = heard - packets[0][1]
      const frames = packets.slice(
        0,
        packets.findIndex((it) => it[1] === heard),
      )
      const counted = frames.reduce((sum, it) => sum + it[2], 0) / AUDIO_RATE
      console.log(
        `  at ${end.toFixed(4)}, counted ${counted.toFixed(4)}, ${length} frames, read ${(1000 * (read - heard)).toFixed(1)} ms later`,
      )
    }
  }
  expect(sources.length).toBe(2)
})
