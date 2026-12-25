import koffi from 'koffi'
import { expect, it } from 'vitest'
import { chooseProcesses, listSoundApps, type Process } from '../src/main/recording/soundApps.ts'
import { createHandler } from '../src/main/windows/appSound.ts'
import { ask, guid, method } from '../src/main/windows/objects.ts'

const program = (processId: number, name: string, parentId = 0): Process => ({
  processId,
  name,
  parentId,
})

const GAME = 10
const processes = [
  program(0, '[System Process]'),
  program(1, 'explorer.exe'),
  program(2, 'steam.exe', 1),
  program(3, 'steamwebhelper.exe', 2),
  program(GAME, 'cs2.exe', 2),
  program(20, 'Spotify.exe', 1),
  program(21, 'Spotify.exe', 20),
  program(30, 'Discord.exe', 1),
  program(31, 'Discord.exe', 30),
  program(40, 'ms-teams.exe', 1),
  program(41, 'msedgewebview2.exe', 40),
  program(42, 'msedgewebview2.exe', 41),
]
const choose = (playing: number[], ...leftOut: string[]) =>
  chooseProcesses({ processes, playing, game: GAME, hearsGame: true, leftOut })

it('hears the game even before it plays anything', () => {
  expect(choose([], 'spotify')).toEqual([GAME])
})

it('hears everything but the apps that are left out', () => {
  expect(choose([0, GAME, 21, 31, 42], 'spotify')).toEqual([GAME, 31, 42])
  expect(choose([0, GAME, 21, 31, 42], 'spotify', 'ms-teams')).toEqual([GAME, 31])
})

it('hears no app twice', () => {
  expect(choose([30, 31, GAME, 2, 3], 'spotify')).toEqual([GAME, 30, 3])
})

it('never hears a left out app through the one that has started it', () => {
  expect(choose([1, 20, 31], 'spotify')).toEqual([GAME, 31])
  expect(choose([20, 21, 31], 'discord')).toEqual([GAME, 20])
})

it('hears the game when the app that has started it is left out', () => {
  expect(choose([2, 3, GAME], 'steam', 'steamwebhelper')).toEqual([GAME])
})

it('hears everything but the game', () => {
  const helper = program(11, 'overlay.exe', GAME)
  const chooseOthers = (playing: number[], ...leftOut: string[]) =>
    chooseProcesses({
      processes: [...processes, helper],
      playing,
      game: GAME,
      hearsGame: false,
      leftOut,
    })
  expect(chooseOthers([])).toEqual([])
  expect(chooseOthers([0, GAME, 21, 31])).toEqual([21, 31])
  expect(chooseOthers([GAME, 21, 31], 'spotify')).toEqual([31])
  // Steam has started the game, and the game has started its own helper.
  expect(chooseOthers([2, 3, GAME, 11, 21])).toEqual([3, 21])
})

it('copes with programs that have ended, and with numbers that are used again', () => {
  const odd = [program(5, 'a.exe', 6), program(6, 'b.exe', 5), program(7, 'c.exe', 99)]
  const playing = [7, 8]
  const choice = { hearsGame: true, leftOut: ['x'] }
  expect(chooseProcesses({ processes: odd, playing, game: 5, ...choice })).toEqual([5, 7])
})

it('lists the apps that play sound, without games and parts of Windows', () => {
  const apps = listSoundApps(processes, [0, 1, 3, GAME, 20, 21, 31, 42], ['chrome', 'discord'])
  expect(apps.map(({ name }) => name)).toEqual(['Chrome', 'Discord', 'Spotify', 'Steam', 'Teams'])
  expect(apps[2].id).toBe('spotify')
})

it('can be called by Windows when the sound of an app is open', () => {
  const done: bigint[] = []
  const handler = createHandler((operation) => done.push(operation))
  const query = method(0, 'Test_QueryInterface', 'const void *interface', '_Out_ void **object')
  const complete = method(3, 'Test_ActivateCompleted', 'void *operation')

  const agile = guid('94EA2B94-E9CC-49E0-C0FF-EE64CA8F5B90')
  expect(koffi.address(ask(query, handler, agile))).toBe(koffi.address(handler))
  expect(() => ask(query, handler, guid('00000003-0000-0000-C000-000000000046'))).toThrow(
    '80004002',
  )
  complete(handler, 1234n)
  expect(done).toEqual([1234n])
})
