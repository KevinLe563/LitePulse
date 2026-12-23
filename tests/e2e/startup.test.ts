import { readFile } from 'node:fs/promises'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { hasFfmpeg } from '../support/ffmpeg.ts'
import { TestApp } from './testApp.ts'

describe.skipIf(!hasFfmpeg)('starting with Windows', () => {
  let app: TestApp
  beforeEach(async () => {
    app = await TestApp.create()
  })
  afterEach(() => app.remove())

  it('waits without a window, and shows one when it is started again', async () => {
    await app.launch('--hidden')
    // It has found out by now how to record, which takes longer than opening a window.
    await expect.poll(() => readFile(app.logFile, 'utf8').catch(() => '')).toContain('Encoder:')
    const windows = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)
    expect(await windows()).toBe(0)

    await app.launchAgain()
    await app.waitForWindow()
    expect(await windows()).toBe(1)
  })
})
