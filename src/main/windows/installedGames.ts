import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app, nativeImage } from 'electron'
import koffi from 'koffi'
import { GAMES, type GameId } from '../../shared/games.ts'
import { findSteamGame } from './steam.ts'

/** What Windows and Steam know about the games on this computer. */
export interface InstalledGames {
  /** Resolves to a picture in the PNG format, or to nothing if the game isn't installed. */
  readIcon: (game: GameId) => Promise<Buffer | undefined>
  /** Where a game from Steam is installed. */
  findFolder: (game: GameId) => string | undefined
}

interface Key {
  root: number
  path: string
}

const CURRENT_USER = 0x80000001 | 0
const EVERYBODY = 0x80000002 | 0

/** Where Windows keeps its lists of installed programs. */
const LIST = 'Microsoft\\Windows\\CurrentVersion\\Uninstall'
const LISTS: Key[] = [
  { root: CURRENT_USER, path: `Software\\${LIST}` },
  { root: EVERYBODY, path: `Software\\${LIST}` },
  // For what 32-bit programs have installed, such as Steam.
  { root: EVERYBODY, path: `Software\\WOW6432Node\\${LIST}` },
]

/** Where Riot keeps the icons of its games. */
const RIOT_FILES = 'Riot Games\\Metadata'

const STEAM: Key = { root: CURRENT_USER, path: 'Software\\Valve\\Steam' }

export function loadInstalledGames(): InstalledGames {
  const registry = loadRegistry()

  /**
   * Reads the icon that Windows shows for a game too. LitePulse can't bring these icons along,
   * because the makers of the games don't allow that.
   */
  async function readIcon(game: GameId): Promise<Buffer | undefined> {
    const { name, nickname = name, starter, riotId, steamId } = GAMES[game]
    const names = [name.toLowerCase(), nickname.toLowerCase()]
    const entry = LISTS.flatMap(registry.list).find(
      (entry) =>
        names.includes(registry.read(entry, 'DisplayName')?.toLowerCase() ?? '') ||
        entry.path.endsWith(`\\Steam App ${steamId}`) ||
        entry.path.endsWith(`\\Riot Game ${riotId}`),
    )
    // There can be quotes around the path, and the number of an icon in the file behind it.
    const icon = entry && registry.read(entry, 'DisplayIcon')
    const [, iconFile] = icon?.match(/^"?(.+?)"?(?:,-?\d+)?$/) ?? []
    const folder = entry && registry.read(entry, 'InstallLocation')
    const steamFolder = findFolder(game)
    const { ProgramData } = process.env
    const files = [
      iconFile,
      folder && join(folder, starter),
      steamFolder && join(steamFolder, starter),
      riotId && ProgramData && join(ProgramData, RIOT_FILES, riotId, `${riotId}.ico`),
    ]
    for (const file of files) {
      if (!file || !existsSync(file)) continue
      const isPicture = file.toLowerCase().endsWith('.ico')
      const image = isPicture ? nativeImage.createFromPath(file) : await app.getFileIcon(file)
      if (!image.isEmpty()) return image.toPNG()
    }
    return undefined
  }

  function findFolder(game: GameId): string | undefined {
    const { steamId } = GAMES[game]
    const steamFolder = registry.read(STEAM, 'SteamPath')
    return steamId && steamFolder ? findSteamGame(steamFolder, steamId) : undefined
  }

  return { readIcon, findFolder }
}

const MAY_READ = 0x20019
const ONLY_TEXT = 0x2

/** Reads the settings that Windows and its programs keep. */
function loadRegistry() {
  const advapi32 = koffi.load('advapi32.dll')
  const openKey = advapi32.func(
    'int32_t __stdcall RegOpenKeyExW(intptr_t root, const char16_t *key, uint32_t options, uint32_t access, _Out_ intptr_t *result)',
  )
  const nextKey = advapi32.func(
    'int32_t __stdcall RegEnumKeyExW(intptr_t key, uint32_t index, _Out_ void *name, _Inout_ uint32_t *length, void *reserved, void *class, void *classLength, void *time)',
  )
  const closeKey = advapi32.func('int32_t __stdcall RegCloseKey(intptr_t key)')
  const getValue = advapi32.func(
    'int32_t __stdcall RegGetValueW(intptr_t root, const char16_t *key, const char16_t *name, uint32_t flags, void *type, _Out_ void *data, _Inout_ uint32_t *size)',
  )

  /** The keys inside of another one. */
  function list({ root, path }: Key): Key[] {
    const handle = [0]
    if (openKey(root, path, 0, MAY_READ, handle) !== 0) return []
    const keys: Key[] = []
    // No name is longer than 255 characters.
    const name = Buffer.alloc(512)
    for (let length = [256]; ; length = [256]) {
      if (nextKey(handle[0], keys.length, name, length, null, null, null, null) !== 0) break
      keys.push({ root, path: `${path}\\${name.toString('utf16le', 0, length[0] * 2)}` })
    }
    closeKey(handle[0])
    return keys
  }

  function read({ root, path }: Key, name: string): string | undefined {
    const data = Buffer.alloc(2048)
    const size = [data.length]
    if (getValue(root, path, name, ONLY_TEXT, null, data, size) !== 0) return undefined
    const [text] = data.toString('utf16le', 0, size[0]).split('\0', 1)
    return text || undefined
  }

  return { list, read }
}
