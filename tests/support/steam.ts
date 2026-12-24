import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/** Says where Steam keeps games, besides its own folder. */
export function addPlace(steam: string, place: string): Promise<void> {
  return write(join(steam, 'steamapps', 'libraryfolders.vdf'), { path: place })
}

/** Installs a game in one of these places, and returns its folder. */
export async function addSteamGame(place: string, id: number, name: string): Promise<string> {
  const values = { appid: `${id}`, name: 'A game', installdir: name }
  await write(join(place, 'steamapps', `appmanifest_${id}.acf`), values)
  return join(place, 'steamapps', 'common', name)
}

/** Steam puts a backslash in front of every quote and backslash in a value. */
async function write(file: string, values: Record<string, string>): Promise<void> {
  const lines = Object.entries(values).map(
    ([name, value]) => `\t\t"${name}"\t\t${JSON.stringify(value)}\n`,
  )
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, `"files"\n{\n\t"0"\n\t{\n${lines.join('')}\t}\n}\n`)
}
