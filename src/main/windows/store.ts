import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { join, sep } from 'node:path'
import { app } from 'electron'

/** Whether this is the LitePulse from the Microsoft Store, which the Store keeps up to date. */
export const isFromStore = process.windowsStore === true

const MOVED = ['settings.json', 'montage.json']

/**
 * Windows hides what an app from the Store writes into the usual folder from all other
 * programs. Discord then couldn't open a copied clip. This folder is the app's own, everyone
 * sees the same files in it, and Windows deletes it together with the app.
 */
function moveToOwnFolder(): void {
  const { LOCALAPPDATA } = process.env
  const name = packageFamily(process.execPath)
  if (!LOCALAPPDATA || !name || app.commandLine.hasSwitch('user-data-dir')) return
  const folder = join(LOCALAPPDATA, 'Packages', name, 'LocalState')
  const isNew = !existsSync(join(folder, 'settings.json'))
  mkdirSync(folder, { recursive: true })
  if (isNew) moveIn(app.getPath('userData'), folder)
  app.setPath('userData', folder)
}

/** Takes over the settings of a LitePulse that was installed without the Store. */
function moveIn(from: string, to: string): void {
  for (const file of MOVED) {
    try {
      if (existsSync(join(from, file))) copyFileSync(join(from, file), join(to, file))
    } catch {
      // Then the player starts with new settings.
    }
  }
}

/**
 * The name that Windows gives the app's folders, for a program in a folder like
 * `LitePulse_1.0.0.0_x64__abc`. That has the version and the kind of processor too.
 */
export function packageFamily(program: string): string | undefined {
  const folder = program.split(sep).find((part) => part.includes('__'))
  const [, name, publisher] = folder?.match(/^([^_]+)_.*__([^_]+)$/) ?? []
  return name && publisher && `${name}_${publisher}`
}

if (isFromStore) moveToOwnFolder()
