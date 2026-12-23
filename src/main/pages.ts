import { join } from 'node:path'
import { BrowserWindow, shell } from 'electron'

const BACKGROUND = '#10141a'
const TITLE_BAR_HEIGHT = 40

export function openMainWindow(icon: string): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    icon,
    title: 'LitePulse',
    backgroundColor: BACKGROUND,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: BACKGROUND, symbolColor: '#e8ecf2', height: TITLE_BAR_HEIGHT },
    webPreferences: { preload: preload('ui') },
  })
  window.once('ready-to-show', () => window.show())
  loadPage(window, 'index')
  return window
}

export function openSoundWindow(sources: string[]): BrowserWindow {
  const window = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: preload('sound'),
      // Keeps this window's permissions apart from those of the main window.
      partition: 'sound',
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  })
  loadPage(window, 'sound', sources.join('&'))
  return window
}

/** Shows one of the app's own pages, and makes sure that it stays there. */
function loadPage(window: BrowserWindow, page: string, search = ''): void {
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  // Set while developing, so that changes to a page show up at once.
  const { ELECTRON_RENDERER_URL } = process.env
  if (ELECTRON_RENDERER_URL) void window.loadURL(`${ELECTRON_RENDERER_URL}/${page}.html?${search}`)
  else void window.loadFile(join(import.meta.dirname, `../renderer/${page}.html`), { search })
}

const preload = (name: string) => join(import.meta.dirname, `../preload/${name}.cjs`)
