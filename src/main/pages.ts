import { release } from 'node:os'
import { join } from 'node:path'
import { BrowserWindow, nativeTheme, type Point, screen, shell } from 'electron'
import type { Game } from '../shared/games.ts'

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

/** Opens a hidden window that listens to the microphone. */
export function openMicrophoneWindow(): BrowserWindow {
  const window = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: preload('microphone'),
      // Only without a sandbox can the preload script read the computer's clock. This page
      // is part of the app, and doesn't load anything else.
      sandbox: false,
      // Keeps this window's permissions apart from those of the main window.
      partition: 'microphone',
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  })
  loadPage(window, 'microphone')
  return window
}

const OVERLAY_SIZE = { width: 380, height: 68 }
const OVERLAY_MARGIN = 24
/** The first version of Windows that can leave a window out of a video, and not only black it out. */
const WINDOWS_10_2004 = 19_041

/** That a recording has started, with the key for clips, or how many seconds were clipped. */
type OverlayMessage = { hotkey: string } | { clipped: string }

let overlay: BrowserWindow | undefined

/**
 * Tells the player something about the recording of a game, on the screen that starts at the
 * given point, in pixels.
 *
 * It is an ordinary window, just like the notifications of Windows, so the game doesn't
 * notice any of this. The page closes it after a few seconds.
 */
export function openOverlay(
  origin: Point,
  { name, overlayCorner }: Game,
  message: OverlayMessage,
): void {
  const { bounds } = screen.getDisplayNearestPoint(screen.screenToDipPoint(origin))
  const isTopLeft = overlayCorner === 'top left'
  const right = bounds.width - OVERLAY_SIZE.width - OVERLAY_MARGIN
  const bottom = bounds.height - OVERLAY_SIZE.height - OVERLAY_MARGIN
  overlay?.destroy()
  const window = new BrowserWindow({
    ...OVERLAY_SIZE,
    x: bounds.x + (isTopLeft ? OVERLAY_MARGIN : right),
    y: bounds.y + (isTopLeft ? OVERLAY_MARGIN : bottom),
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    focusable: false,
    skipTaskbar: true,
    title: 'LitePulse overlay',
    webPreferences: { backgroundThrottling: false },
  })
  overlay = window
  // Otherwise, it would also be in recordings of the whole screen.
  window.setContentProtection(Number(release().split('.')[2]) >= WINDOWS_10_2004)
  window.setAlwaysOnTop(true, 'screen-saver')
  window.once('ready-to-show', () => window.showInactive())
  // A game that is starting can put itself on top of everything more than once.
  const timer = setInterval(() => window.moveTop(), 500)
  window.on('closed', () => {
    clearInterval(timer)
    if (overlay === window) overlay = undefined
  })
  window.webContents.on('render-process-gone', () => window.destroy())
  const details = new URLSearchParams({ name, corner: overlayCorner, ...message })
  loadPage(window, 'overlay', `${details}`)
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
