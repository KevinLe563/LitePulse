import { readFile } from 'node:fs/promises'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { hasFfmpeg } from '../support/ffmpeg.ts'
import { PATIENCE } from '../support/patience.ts'
import { TestApp } from './testApp.ts'

describe.skipIf(!hasFfmpeg)('starting with Windows', () => {
  let app: TestApp
  beforeEach(async () => {
    app = await TestApp.create()
  })
  afterEach(() => app.remove())

  it('waits without a window, and shows one when it is started again', async () => {
    await app.launch('--hidden')
    // By the time that it knows how to record, there would be a window. That takes many
    // seconds on a computer without a graphics card.
    const log = () => readFile(app.logFile, 'utf8').catch(() => '')
    await expect.poll(log, { timeout: 40_000 * PATIENCE }).toContain('Encoder:')
    const windows = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)
    expect(await windows()).toBe(0)

    await app.launchAgain()
    await app.waitForWindow()
    expect(await windows()).toBe(1)
  })
})
