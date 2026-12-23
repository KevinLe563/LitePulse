import { existsSync } from 'node:fs'
import { cp, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Settings } from '../../src/shared/settings.ts'
import { TestApp } from '../e2e/testApp.ts'
import { PretendGame } from './pretendGame.ts'

/**
 * This is the only test of how the app finds a game and captures it, because neither
 * exists outside of Windows.
 */
describe.each<[Settings['captureMethod'], Settings['maxHeight']]>([
  ['window', 720],
  ['screen', 720],
  ['screen', 1080],
])('recording the %s in %ip', (captureMethod, maxHeight) => {
  /** What was recorded goes here, together with pictures of the screen, for looking at them. */
  const results = join('test-results', `${captureMethod} ${maxHeight}`)
  let app: TestApp
  let game: PretendGame | undefined
  const takePicture = async (name: string) => {
    await mkdir(results, { recursive: true })
    const screen = ['-f', 'gdigrab', '-i', 'desktop', '-frames:v', '1']
    await app.ffmpeg.run([...screen, join(results, `${name}.png`)])
  }
  afterEach(async () => {
    await game?.close()
    await app.close()
    console.log(await readFile(app.logFile, 'utf8'))
    await cp(app.libraryFolder, results, { recursive: true })
    await app.remove()
  })

  it('finds the game, records it and spots what happens', async () => {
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
    await takePicture('overlay')

    await recorder.getByText(/Deaths\s*1/).waitFor({ timeout: 60_000 })
    await game.close()
    await recorder.getByText('Waiting for VALORANT').waitFor()

    const { videos, encoder } = await app.state()
    const [recording] = videos.filter((video) => video.kind === 'recording')
    const [clip] = videos.filter((video) => video.kind === 'clip')
    expect(recording.events.map((event) => event.kind)).toEqual(['kill', 'kill', 'death'])
    expect(recording.events[1].headshot).toBe(true)
    expect(recording.events[1].time - recording.events[0].time).toBeCloseTo(3, 0)
    const file = await app.ffmpeg.probe(join(app.libraryFolder, recording.file))
    expect(file).toMatchObject({ width: (maxHeight * 16) / 9, height: maxHeight })
    expect(file.duration).toBeCloseTo(recording.duration, 1)
    console.log(`Recorded ${file.duration} seconds with ${encoder?.name}`)

    // Windows can refuse to delete a file that is open, and the editor has it open.
    const { page } = app
    await page.getByRole('button', { name: 'Open Double kill' }).click()
    await page.waitForFunction(() => (document.querySelector('video')?.readyState ?? 0) > 1)
    await page.keyboard.press('f')
    await page.waitForFunction(() => document.fullscreenElement)
    await takePicture('full screen')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'More for Double kill' }).click()
    await page.getByRole('button', { name: 'Delete', exact: true }).click()
    await page.getByText('Moved “Double kill” to the Recycle Bin').waitFor()
    expect(existsSync(join(app.libraryFolder, clip.file))).toBe(false)
  })
})
