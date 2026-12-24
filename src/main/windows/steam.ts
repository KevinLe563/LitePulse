import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Finds the folder of a game in any of the places where Steam keeps games. */
export function findSteamGame(steamFolder: string, id: number): string | undefined {
  const others = readValues(join(steamFolder, 'steamapps', 'libraryfolders.vdf'), 'path')
  for (const place of [steamFolder, ...others]) {
    const games = join(place, 'steamapps')
    const [name] = readValues(join(games, `appmanifest_${id}.acf`), 'installdir')
    if (name) return join(games, 'common', name)
  }
  return undefined
}

/** All values with this name in one of the files of Steam. A line in them is `"name" "value"`. */
function readValues(file: string, name: string): string[] {
  let text = ''
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    // Not every place has every game.
  }
  const values = text.matchAll(new RegExp(`"${name}"\\s+"((?:[^"\\\\]|\\\\.)*)"`, 'g'))
  return [...values].map(([, value]) => value.replace(/\\(.)/g, '$1'))
}
