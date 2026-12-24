import { execFile, spawn } from 'node:child_process'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { promisify } from 'node:util'
import { _electron } from 'playwright'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Ffmpeg } from '../../src/main/ffmpeg/ffmpeg.ts'
import { FFMPEG } from '../support/ffmpeg.ts'
import { PATIENCE } from '../support/patience.ts'
import { UpdateServer } from '../support/updateServer.ts'

const run = promisify(execFile)

/** The app without its helpers, and the title of its window if there is one. */
const FIND_APP = `
  Get-CimInstance Win32_Process -Filter "Name='LitePulse.exe'" |
    Where-Object CommandLine -notmatch '--type=' |
    ForEach-Object { "$($_.CommandLine)|$((Get-Process -Id $_.ProcessId).MainWindowTitle)" }`

/**
 * The app gets the version that it already has, and believes that it is a newer one. This
 * runs after the other tests, because installing the app again undoes what the workflow
 * has changed about it.
 */
describe('updating', () => {
  const program = process.env.LITEPULSE_APP ?? ''
  let server: UpdateServer
  beforeEach(async () => {
    const installer = (await readdir('dist')).find((file) => /^LitePulse-Setup.*exe$/.test(file))
    server = await UpdateServer.start('99.0.0', await readFile(join('dist', `${installer}`)))
    const config = join(program, '..', 'resources', 'app-update.yml')
    await writeFile(config, server.config('litepulse-updater'))
  })
  afterEach(async () => {
    // This fails if the app isn't running, which the test has noticed by itself then.
    await run('taskkill', ['/IM', 'LitePulse.exe', '/F']).catch(() => {})
    await server.stop()
  })

  const findApp = async () => (await run('pwsh', ['-NoProfile', '-Command', FIND_APP])).stdout

  it('restarts with the new version, and opens the window again', async () => {
    const app = await _electron.launch({ executablePath: program })
    const page = await app.firstWindow()
    // This player is new. The games come from the same place as the updates.
    await page.getByRole('button', { name: 'Choose games' }).click()
    await page.getByRole('button', { name: 'Download VALORANT' }).click()
    await page.getByRole('region', { name: 'Downloaded' }).getByText('VALORANT').waitFor()
    const button = page.getByRole('button', { name: 'Update to 99.0.0' })
    await button.waitFor({ timeout: 60_000 * PATIENCE })
    const closing = app.waitForEvent('close', { timeout: 30_000 * PATIENCE })
    await Promise.all([closing, button.click()])

    await setTimeout(2000)
    await mkdir('test-results', { recursive: true })
    const screen = ['-f', 'gdigrab', '-i', 'desktop', '-frames:v', '1']
    await new Ffmpeg(FFMPEG).run([...screen, 'test-results/installing.png'])
    await expect.poll(findApp, { timeout: 60_000 * PATIENCE }).toMatch(/--updated\s*\|LitePulse/)
  })

  it('happens in the background while the window is closed', async () => {
    spawn(program, ['--hidden'], { detached: true, stdio: 'ignore' }).unref()
    await expect.poll(findApp, { timeout: 90_000 * PATIENCE }).toContain('--updated')
    // By then, the window would be open.
    await setTimeout(5000)
    expect(await findApp()).toMatch(/--updated\s*\|\s*$/)
  })
})
