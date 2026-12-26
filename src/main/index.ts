import { app, clipboard, session } from 'electron'
import { LitePulse, type WindowsParts } from './litePulse.ts'
import { log, openLog } from './log.ts'
import { registerMediaProtocol } from './media.ts'
import { isFromStore } from './windows/store.ts'

registerMediaProtocol()
// Otherwise, the hidden window that listens to the microphone only gets to work when the
// processor has nothing else to do, so never while a game is loading.
app.commandLine.appendSwitch('disable-renderer-backgrounding')
// Windows needs this to show who a notification comes from. It knows that of the Store's apps.
if (!isFromStore) app.setAppUserModelId('app.litepulse')
// Chromium would download a dictionary from Google, only to check the spelling of clip names.
app.on('session-created', (session) => session.setSpellCheckerLanguages([]))

if (app.requestSingleInstanceLock()) {
  app.whenReady().then(start)
} else {
  // LitePulse is already running, and shows its window instead.
  app.quit()
}

async function start(): Promise<void> {
  openLog()
  log(`LitePulse ${app.getVersion()} on ${process.platform} ${process.getSystemVersion()}`)
  // Recording goes on when something else breaks.
  process.on('uncaughtException', (error) => log('Unexpected error', error))
  process.on('unhandledRejection', (error) => log('Unexpected error', error))
  session.defaultSession.setPermissionRequestHandler((_contents, permission, allow) => {
    allow(permission === 'fullscreen')
  })

  const litePulse = new LitePulse(await loadWindowsParts())
  litePulse.start(process.argv)

  app.on('second-instance', () => litePulse.openWindow())
  // Without this, the app would quit together with its last window.
  app.on('window-all-closed', () => {})
  app.once('before-quit', (event) => {
    event.preventDefault()
    litePulse.shutDown().finally(() => app.exit())
  })
}

/** Everything that asks Windows directly. The tests also run without it, on Linux. */
async function loadWindowsParts(): Promise<WindowsParts> {
  if (process.platform !== 'win32') {
    const installedGames = { readIcon: async () => undefined, findFolder: () => undefined }
    // Files need Windows, but the tests can see from this which one it would be.
    const copyFile = (file: string) => clipboard.writeText(file)
    return { findGames: () => [], idleTime: () => 0, installedGames, copyFile }
  }
  const { loadAudioApi } = await import('./windows/audioApi.ts')
  const { createAppIcons } = await import('./windows/appIcons.ts')
  const { createChime } = await import('./windows/chime.ts')
  const { createFileCopier } = await import('./windows/copyFile.ts')
  const { createGameFinder } = await import('./windows/findGame.ts')
  const { createIdleTimer } = await import('./windows/idleTime.ts')
  const { loadInstalledGames } = await import('./windows/installedGames.ts')
  const { createSoundDevices } = await import('./windows/soundDevices.ts')
  const { createProcessList } = await import('./windows/processes.ts')
  const { default: startWorker } = await import('./windows/appSoundWorker.ts?nodeWorker')
  const audio = loadAudioApi()
  const listProcesses = createProcessList()
  return {
    findGames: createGameFinder(listProcesses),
    idleTime: createIdleTimer(),
    copyFile: createFileCopier(),
    installedGames: loadInstalledGames(),
    soundDevices: createSoundDevices(audio, listProcesses, () => startWorker({})),
    readAppIcon: createAppIcons(listProcesses),
    playChime: createChime(audio),
  }
}
