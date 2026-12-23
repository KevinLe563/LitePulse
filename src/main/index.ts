import { existsSync } from 'node:fs'
import { app, session } from 'electron'
import { LitePulse } from './litePulse.ts'
import { LOG_FILE, log, openLog } from './log.ts'
import { registerMediaProtocol } from './media.ts'

registerMediaProtocol()
// Windows needs this to show who a notification comes from.
app.setAppUserModelId('app.litepulse')
// Chromium would download a dictionary from Google, only to check the spelling of clip names.
app.on('session-created', (session) => session.setSpellCheckerLanguages([]))

if (app.requestSingleInstanceLock()) {
  app.whenReady().then(start)
} else {
  // LitePulse is already running, and shows its window instead.
  app.quit()
}

async function start(): Promise<void> {
  const hasRunBefore = existsSync(LOG_FILE)
  openLog()
  log(`LitePulse ${app.getVersion()} on ${process.platform} ${process.getSystemVersion()}`)
  // Recording goes on when something else breaks.
  process.on('uncaughtException', (error) => log('Unexpected error', error))
  process.on('unhandledRejection', (error) => log('Unexpected error', error))
  session.defaultSession.setPermissionRequestHandler((_contents, permission, allow) => {
    allow(permission === 'fullscreen')
  })

  const litePulse = new LitePulse(await createGameFinder(), hasRunBefore)
  litePulse.start(process.argv)

  app.on('second-instance', () => litePulse.openWindow())
  // Without this, the app would quit together with its last window.
  app.on('window-all-closed', () => {})
  app.once('before-quit', (event) => {
    event.preventDefault()
    litePulse.shutDown().finally(() => app.exit())
  })
}

async function createGameFinder() {
  if (process.platform !== 'win32') return () => []
  return (await import('./windows/findGame.ts')).createGameFinder()
}
