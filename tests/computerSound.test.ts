import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { listenToComputer } from '../src/main/recording/computerSound.ts'

/** The devices to listen to, as Windows would name them. */
let needed: string[]
/** The ones that somebody has just unplugged. */
let gone: Set<string>
/** The ones that are open. */
let open: string[]
let heard: Set<string>
let problems: boolean[]
/** The apps that the player doesn't want to hear. */
let leftOut: string[]
let stop: () => void

beforeEach(() => {
  vi.useFakeTimers()
  needed = ['speakers']
  leftOut = []
  gone = new Set()
  open = []
  heard = new Set()
  problems = []
})
afterEach(() => vi.useRealTimers())

function start(): void {
  const check = (id: string) => {
    if (gone.has(id)) throw new Error(`${id} are gone`)
  }
  stop = listenToComputer({
    devices: {
      find: (_game, { leftOut }) => {
        if (needed.length === 0) throw new Error('No devices')
        return leftOut.length > 0 ? ['game', 'other app'] : needed
      },
      listApps: () => [],
      open: async (id) => {
        check(id)
        open.push(id)
        const read = () => {
          check(id)
          return [{ pcm: new Int16Array(960), heardAt: 1 }]
        }
        const close = () => {
          open = open.filter((entry) => entry !== id)
        }
        return { read, close }
      },
    },
    gameProcess: 1,
    choice: () => ({ hearsGame: true, leftOut }),
    onSound: (id) => heard.add(id),
    onProblem: (hasProblem) => problems.push(hasProblem),
    log: () => {},
  })
}

/** Lets some seconds pass, and returns what has been heard in them. */
async function listen(seconds: number): Promise<string[]> {
  heard.clear()
  await vi.advanceTimersByTimeAsync(seconds * 1000)
  return [...heard]
}

it('hears every device that is needed, until it is told to stop', async () => {
  needed = ['speakers', 'headphones']
  start()
  expect(await listen(1)).toEqual(['speakers', 'headphones'])
  stop()
  expect(open).toEqual([])
  expect(await listen(10)).toEqual([])
})

it('follows the player to another device', async () => {
  start()
  expect(await listen(3)).toEqual(['speakers'])
  needed = ['headphones']
  await listen(3)
  expect(open).toEqual(['headphones'])
  expect(await listen(3)).toEqual(['headphones'])
  expect(problems).toEqual([])
})

it('goes on right after a device has been unplugged', async () => {
  start()
  gone.add('speakers')
  needed = ['headphones']
  expect(await listen(0.5)).toEqual(['headphones'])
  expect(problems).toEqual([])
})

it('tells when it hears nothing, and when that is over', async () => {
  needed = []
  start()
  await listen(10)
  expect(problems).toEqual([true])
  needed = ['speakers']
  expect(await listen(3)).toEqual(['speakers'])
  expect(problems).toEqual([true, false])
})

it('still hears the game when another device does not work', async () => {
  needed = ['speakers', 'headphones']
  gone.add('speakers')
  start()
  expect(await listen(3)).toEqual(['headphones'])
  expect(problems).toEqual([true])
})

it('leaves out apps from the moment the player wants that', async () => {
  start()
  expect(await listen(3)).toEqual(['speakers'])
  leftOut = ['spotify']
  await listen(3)
  expect(open).toEqual(['game', 'other app'])
  leftOut = []
  await listen(3)
  expect(open).toEqual(['speakers'])
  expect(problems).toEqual([])
})

it('closes what opens after the end', async () => {
  start()
  stop()
  await listen(3)
  expect(open).toEqual([])
})
