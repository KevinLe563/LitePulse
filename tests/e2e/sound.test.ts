import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { hasFfmpeg, makeMatch } from '../support/ffmpeg.ts'
import { TestApp } from './testApp.ts'

/** Chromium's own microphone, which beeps twice a second. */
const MICROPHONE = '--use-fake-device-for-media-stream'
const BLOCKED = '--use-fake-ui-for-media-stream=deny'

describe.skipIf(!hasFfmpeg)('recording the microphone', () => {
  let app: TestApp
  beforeEach(async () => {
    app = await TestApp.create({ recordSound: false, recordMicrophone: true, quality: 'small' })
    const match = join(app.folder, 'match.mp4')
    await makeMatch(match, 30, [{ at: 1, killer: 'me', victim: 'enemy' }])
    await writeFile(app.gameFile, match)
  })
  afterEach(() => app.remove())

  const recorder = () => app.page.getByRole('region', { name: 'Recorder' })

  it('goes on when headphones are plugged in, and after a crash', async () => {
    await app.open(MICROPHONE)
    const stopButton = recorder().getByRole('button', { name: 'Stop recording' })
    await stopButton.waitFor()
    await sleep(4000)
    await app.evaluate(({ webContents }) => {
      const listener = webContents.getAllWebContents().find((page) => page.getURL().match(/sound/))
      return listener?.executeJavaScript(
        "navigator.mediaDevices.dispatchEvent(new Event('devicechange'))",
      )
    })
    await sleep(3000)
    await app.evaluate(({ webContents }) => {
      const listener = webContents.getAllWebContents().find((page) => page.getURL().match(/sound/))
      listener?.forcefullyCrashRenderer()
    })
    await sleep(6000)
    await stopButton.click()
    await expect.poll(async () => (await app.state()).videos.length).toBe(1)

    const { videos, soundProblems } = await app.state()
    expect(soundProblems).toEqual({})
    const file = join(app.libraryFolder, videos[0].file)
    const filters = ['-vn', '-af', 'silencedetect=noise=-40dB:duration=0.1']
    const log = await app.ffmpeg.run(['-i', file, ...filters, '-f', 'null', '-'])
    const beeps = [...log.matchAll(/silence_end: ([\d.]+)/g)].map(([, time]) => Number(time))
    // The last one is only the end of the sound.
    const gaps = beeps.slice(1, -1).map((time, i) => time - beeps[i])
    expect(Math.max(...gaps)).toBeLessThan(4)
    expect(beeps.at(-2)).toBeGreaterThan(videos[0].duration - 3)
    // The microphone itself is up to 10 ms off.
    const regular = gaps.filter((gap) => Math.abs(gap - 0.5) < 0.012)
    expect(regular.length).toBeGreaterThan(gaps.length - 5)
  })

  it('tells the player how to allow it', async () => {
    await app.open(MICROPHONE, BLOCKED)
    await recorder().getByText('Windows is blocking your microphone').waitFor()
    const { page } = app
    await page.getByRole('button', { name: 'Settings' }).click()
    const pages = page.getByRole('navigation', { name: 'Settings' })
    await pages.getByRole('button', { name: 'Video & audio' }).click()
    await page.getByRole('button', { name: 'Allow in Windows' }).waitFor()

    // Anywhere else in the row, a click still changes the setting.
    await page.getByText('Microphone', { exact: true }).click()
    await page.getByRole('button', { name: 'Allow in Windows' }).waitFor({ state: 'detached' })
    await expect.poll(async () => (await app.savedSettings()).recordMicrophone).toBe(false)
  })
})
