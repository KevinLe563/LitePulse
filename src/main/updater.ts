import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app } from 'electron'
import { NsisUpdater } from 'electron-updater'
import type { UpdateStatus } from '../shared/status.ts'
import { log } from './log.ts'
import { isFromStore } from './windows/store.ts'

/** Exists while an update is installed that has closed the window. */
const REOPEN_FILE = join(app.getPath('userData'), 'reopen')

/**
 * Says where the releases are. The installer brings this file along. To try updates without
 * installing the app, `LITEPULSE_TEST_UPDATES` can have the path of one.
 */
const CONFIG_FILE = app.isPackaged
  ? join(process.resourcesPath, 'app-update.yml')
  : process.env.LITEPULSE_TEST_UPDATES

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
    // Otherwise, this is a random number that stands for this one installation.
    updater.requestHeaders = { 'x-user-staging-id': '' }
    updater.on('download-progress', ({ percent }) => {
      const { status } = this
      if (status.state === 'downloading') this.show({ ...status, percent: Math.floor(percent) })
    })
    if (!app.isPackaged && CONFIG_FILE) {
      updater.forceDevUpdateConfig = true
      updater.updateConfigPath = CONFIG_FILE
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

/**
 * The address of the files that were released together with this version of the app. The one
 * from the Store brings them along, because its apps should get all of their code from there.
 */
export function releaseAddress(): string {
  if (isFromStore) return pathToFileURL(join(process.resourcesPath, 'games')).href
  if (!CONFIG_FILE) return pathToFileURL(join(app.getAppPath(), 'dist', 'games')).href
  const config = readFileSync(CONFIG_FILE, 'utf8')
  const read = (key: string) => config.match(new RegExp(`^${key}: (.+)$`, 'm'))?.[1]
  const repository = `https://github.com/${read('owner')}/${read('repo')}`
  return read('url') ?? `${repository}/releases/download/v${app.getVersion()}`
}

/** Whether the app was closed by an update that should open the window again. */
export function shouldReopen(): boolean {
  const isReopening = existsSync(REOPEN_FILE)
  rmSync(REOPEN_FILE, { force: true })
  return isReopening
}
