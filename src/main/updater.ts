import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { NsisUpdater } from 'electron-updater'
import type { UpdateStatus } from '../shared/status.ts'
import { log } from './log.ts'

/** Exists while an update is installed that has closed the window. */
const REOPEN_FILE = join(app.getPath('userData'), 'reopen')

/** Downloads new versions of LitePulse from its releases on GitHub, and installs them. */
export class Updater {
  status: UpdateStatus = { state: 'none' }

  private readonly updater = new NsisUpdater()
  private readonly onChange: () => void
  private checking: Promise<boolean> | undefined

  constructor(onChange: () => void) {
    this.onChange = onChange
    const { updater } = this
    updater.logger = null
    updater.disableWebInstaller = true
    updater.autoInstallOnAppQuit = false
    updater.on('download-progress', ({ percent }) => {
      const { status } = this
      if (status.state === 'downloading') this.show({ ...status, percent: Math.floor(percent) })
    })

    // A file like the `app-update.yml` of the installed app, to try this without installing it.
    const { LITEPULSE_TEST_UPDATES } = process.env
    if (!app.isPackaged && LITEPULSE_TEST_UPDATES) {
      updater.forceDevUpdateConfig = true
      updater.updateConfigPath = LITEPULSE_TEST_UPDATES
    }
  }

  /** Downloads a newer version, and resolves to whether there is one. */
  check(): Promise<boolean> {
    if (this.status.state === 'ready') return Promise.resolve(true)
    this.checking ??= this.download().finally(() => {
      this.checking = undefined
    })
    return this.checking
  }

  /**
   * Closes the app, and starts it again with the new version. If the window is open, the
   * player sees the progress and gets the window back.
   */
  install({ isWindowOpen }: { isWindowOpen: boolean }): void {
    if (this.status.state !== 'ready') return
    log(`Updating to ${this.status.version}`)
    if (isWindowOpen) writeFileSync(REOPEN_FILE, '')
    this.updater.quitAndInstall(!isWindowOpen, true)
  }

  private async download(): Promise<boolean> {
    this.show({ state: 'checking' })
    try {
      const result = await this.updater.checkForUpdates()
      if (!result?.isUpdateAvailable) {
        this.show({ state: 'none' })
        return false
      }
      const { version } = result.updateInfo
      this.show({ state: 'downloading', version, percent: 0 })
      await result.downloadPromise
      this.show({ state: 'ready', version })
      return true
    } catch (error) {
      const isFound = this.status.state === 'downloading'
      const problem = isFound ? "Couldn't download the update" : "Couldn't check for updates"
      // The other lines hold the whole answer of the server.
      const [reason] = `${error}`.split('\n', 1)
      log(`${problem}: ${reason}`)
      this.show({ state: 'none' })
      throw new Error(problem)
    }
  }

  private show(status: UpdateStatus): void {
    this.status = status
    this.onChange()
  }
}

/** Whether the app was closed by an update that should open the window again. */
export function shouldReopen(): boolean {
  const isReopening = existsSync(REOPEN_FILE)
  rmSync(REOPEN_FILE, { force: true })
  return isReopening
}
