import { join } from 'node:path'
import { BrowserWindow, nativeTheme, type Point, screen, shell } from 'electron'

/** The same as `--page` and `--text` in `app.css`, for the parts that Windows draws. */
const COLORS = {
  light: { page: '#fbfaff', text: '#241e39' },
  dark: { page: '#15121e', text: '#edeaf5' },
}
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
    titleBarStyle: 'hidden',
    titleBarOverlay: { height: TITLE_BAR_HEIGHT },
    webPreferences: { preload: preload('ui') },
  })
  paintWindow(window)
  window.once('ready-to-show', () => window.show())
  loadPage(window, 'index')
  return window
}

/** Gives the window the colors of the current theme. */
export function paintWindow(window: BrowserWindow): void {
  const { page, text } = nativeTheme.shouldUseDarkColors ? COLORS.dark : COLORS.light
  window.setBackgroundColor(page)
  window.setTitleBarOverlay({ color: page, symbolColor: text, height: TITLE_BAR_HEIGHT })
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

const OVERLAY_SIZE = { width: 380, height: 68 }
const OVERLAY_MARGIN = 24

/**
 * Shows a message at the bottom right of the screen that starts at the given point, in
 * pixels. Games have nothing important there, and Riot doesn't want its maps to be covered.
 *
 * It is an ordinary window, just like the notifications of Windows, so the game doesn't
 * notice any of this. The page closes it after a few seconds.
 */
export function openOverlay(corner: Point, message: { game: string; hotkey: string }): void {
  const { bounds } = screen.getDisplayNearestPoint(screen.screenToDipPoint(corner))
  const window = new BrowserWindow({
    ...OVERLAY_SIZE,
    x: bounds.x + bounds.width - OVERLAY_SIZE.width - OVERLAY_MARGIN,
    y: bounds.y + bounds.height - OVERLAY_SIZE.height - OVERLAY_MARGIN,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    focusable: false,
    skipTaskbar: true,
    title: 'LitePulse overlay',
    webPreferences: { backgroundThrottling: false },
  })
  window.setAlwaysOnTop(true, 'screen-saver')
  window.once('ready-to-show', () => window.showInactive())
  // A game that is starting can put itself on top of everything more than once.
  const timer = setInterval(() => window.moveTop(), 500)
  window.on('closed', () => clearInterval(timer))
  window.webContents.on('render-process-gone', () => window.destroy())
  loadPage(window, 'overlay', `${new URLSearchParams(message)}`)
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
