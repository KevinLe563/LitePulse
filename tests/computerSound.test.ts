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
let stop: () => void

beforeEach(() => {
  vi.useFakeTimers()
  needed = ['speakers']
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
      find: () => {
        if (needed.length === 0) throw new Error('No devices')
        return needed
      },
      open: (id) => {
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
    onSound: (id) => heard.add(id),
    onProblem: (hasProblem) => problems.push(hasProblem),
    log: () => {},
  })
}

/** Lets some seconds pass, and returns what has been heard in them. */
function listen(seconds: number): string[] {
  heard.clear()
  vi.advanceTimersByTime(seconds * 1000)
  return [...heard]
}

it('hears every device that is needed, until it is told to stop', () => {
  needed = ['speakers', 'headphones']
  start()
  expect(listen(1)).toEqual(['speakers', 'headphones'])
  stop()
  expect(open).toEqual([])
  expect(listen(10)).toEqual([])
})

it('follows the player to another device', () => {
  start()
  expect(listen(3)).toEqual(['speakers'])
  needed = ['headphones']
  listen(3)
  expect(open).toEqual(['headphones'])
  expect(listen(3)).toEqual(['headphones'])
  expect(problems).toEqual([])
})

it('goes on right after a device has been unplugged', () => {
  start()
  gone.add('speakers')
  needed = ['headphones']
  expect(listen(0.5)).toEqual(['headphones'])
  expect(problems).toEqual([])
})

it('tells when it hears nothing, and when that is over', () => {
  needed = []
  start()
  expect(problems).toEqual([true])
  listen(10)
  needed = ['speakers']
  expect(listen(3)).toEqual(['speakers'])
  expect(problems).toEqual([true, false])
})

it('still hears the game when another device does not work', () => {
  needed = ['speakers', 'headphones']
  gone.add('speakers')
  start()
  expect(listen(3)).toEqual(['headphones'])
  expect(problems).toEqual([true])
})
