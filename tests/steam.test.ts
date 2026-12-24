import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { findSteamGame } from '../src/main/windows/steam.ts'
import { addPlace, addSteamGame } from './support/steam.ts'

let folder: string
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'litepulse-'))
})
afterEach(() => rm(folder, { recursive: true }))

it('finds a game in the folder of Steam, or wherever else it keeps games', async () => {
  const steam = join(folder, 'Steam')
  // Every path on Windows has a backslash. On other systems, it is a part of this name.
  const place = join(folder, 'My\\games')
  expect(findSteamGame(steam, 730)).toBeUndefined()

  const counterStrike = await addSteamGame(place, 730, 'Counter-Strike Global Offensive')
  expect(findSteamGame(steam, 730)).toBeUndefined()
  await addPlace(steam, place)
  expect(findSteamGame(steam, 730)).toBe(counterStrike)
  expect(findSteamGame(steam, 73)).toBeUndefined()

  const aimLab = await addSteamGame(steam, 714010, 'Aim Lab')
  expect(findSteamGame(steam, 714010)).toBe(aimLab)
})
