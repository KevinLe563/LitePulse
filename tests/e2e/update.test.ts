import { chmod, readFile, writeFile } from 'node:fs/promises'
import { type AddressInfo, createServer } from 'node:net'
import { homedir } from 'node:os'
import { join, relative } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { afterEach, describe, expect, it } from 'vitest'
import type { Settings } from '../../src/shared/settings.ts'
import { hasFfmpeg } from '../support/ffmpeg.ts'
import { PATIENCE } from '../support/patience.ts'
import { UpdateServer } from '../support/updateServer.ts'
import { TestApp } from './testApp.ts'

const isWindows = process.platform === 'win32'

/** Every app has a folder in here for its updates. */
const CACHE = isWindows
  ? (process.env.LOCALAPPDATA ?? '')
  : (process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'))

describe.skipIf(!hasFfmpeg)('updates', () => {
  let app: TestApp
  let server: UpdateServer
  afterEach(async () => {
    await app.remove()
    await server.stop()
  })

  /** The installer is a script that writes down how it was started. */
  const start = async (version: string, settings: Partial<Settings> = {}) => {
    app = await TestApp.create(settings)
    const script = `#!/bin/sh\necho "$@" > "${app.folder}/installer.txt"\n`
    server = await UpdateServer.start(version, Buffer.from(script))
    app.updateConfig = join(app.folder, 'app-update.yml')
    await writeFile(app.updateConfig, server.config(relative(CACHE, join(app.folder, 'updates'))))
  }
  const countWindows = () =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)

  // Windows doesn't run such a script. There is a test with the real installer for it.
  it.skipIf(isWindows)('downloads a new version, and has a button to restart with it', async () => {
    await start('99.0.0')
    await app.open()
    const button = app.page.getByRole('button', { name: 'Update to 99.0.0' })
    await button.waitFor()
    await chmod(`${app.folder}/updates/pending/LitePulse-Setup.exe`, 0o755)
    await Promise.all([app.waitForExit(), button.click()])
    const args = () => readFile(`${app.folder}/installer.txt`, 'utf8').catch(() => '')
    await expect.poll(args).toBe('--updated --force-run\n')

    // This is how the installer starts the app afterwards.
    await app.launch('--updated')
    await app.waitForWindow()
  })

  it('installs a new version by itself while the window is closed', async () => {
    await start('99.0.0')
    await app.launch('--hidden')
    await app.waitForExit()
    const log = () => readFile(app.logFile, 'utf8')
    expect(await log()).toContain('Updating to 99.0.0')

    await app.launch('--updated')
    // By the second time that this is in the log, there would be a window.
    const starts = async () => (await log()).split('Encoder:').length - 1
    await expect.poll(starts, { timeout: 30_000 * PATIENCE }).toBe(2)
    expect(await countWindows()).toBe(0)
  })

  it('are the only thing that the app goes online for, next to the games', async () => {
    await start('0.0.1')
    let connections = 0
    // Stands in for every other computer that the app may want to talk to.
    const internet = createServer((socket) => {
      connections++
      socket.destroy()
    })
    await new Promise<void>((resolve) => internet.listen(0, '127.0.0.1', resolve))
    const { port } = internet.address() as AddressInfo
    const rules = `MAP * 127.0.0.1:${port}, EXCLUDE 127.0.0.1`
    await app.launch('--no-proxy-server', `--host-resolver-rules=${rules}`)
    await app.waitForWindow()
    const game = expect.stringMatching(/^valorant-\w{8}\.mjs$/)
    await expect.poll(() => server.requests.toSorted()).toEqual(['latest.yml', game])
    await setTimeout(2000)
    expect(server.requests).toHaveLength(2)
    internet.close()
    expect(connections).toBe(0)
    // Nothing in there may tell one player from another.
    expect(JSON.stringify(server.headers)).not.toMatch(/[\da-f]{8}-[\da-f]{4}/)
  })

  it('leaves it to the player to look for new versions', async () => {
    await start('0.0.1', { autoUpdate: false, games: {} })
    await app.open()
    const { version } = await app.state()
    await app.page.getByText(`v${version}`, { exact: true }).waitFor()
    const button = app.page.getByRole('button', { name: 'Check for updates' })
    await button.waitFor()
    expect(server.requests).toEqual([])

    await button.click()
    await app.page.getByText("You're up to date").waitFor()
    expect(server.requests).toEqual(['latest.yml'])
    await server.stop()
    await button.click()
    await app.page.getByText("Couldn't check for updates").waitFor()
  })
})
