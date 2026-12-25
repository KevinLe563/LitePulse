import { EventEmitter } from 'node:events'
import type { Worker } from 'node:worker_threads'
import { beforeEach, expect, it } from 'vitest'
import { createAppSound, type Order, type Report } from '../src/main/windows/appSoundThread.ts'

/** Stands in for the thread, because only Windows can listen to apps. */
class Thread extends EventEmitter {
  orders: Order[] = []
  unref() {}
  postMessage(order: Order) {
    this.orders.push(order)
  }
  report(report: Report) {
    this.emit('message', report)
  }
}

let threads: Thread[]
let open: ReturnType<typeof createAppSound>
beforeEach(() => {
  threads = []
  open = createAppSound(() => {
    threads.push(new Thread())
    return threads.at(-1) as unknown as Worker
  })
})

const sound = (heardAt: number) => ({ pcm: new Int16Array(2), heardAt })

it('hands over the sound of each app until it is closed', async () => {
  const opening = [open(10), open(20)]
  const [thread] = threads
  expect(thread.orders).toEqual([
    { id: 1, process: 10 },
    { id: 2, process: 20 },
  ])
  for (const id of [1, 2]) thread.report({ id, isOpen: true })
  const [game, chat] = await Promise.all(opening)

  thread.report({ id: 1, sounds: [sound(1)] })
  thread.report({ id: 1, sounds: [sound(2), sound(3)] })
  thread.report({ id: 2, sounds: [sound(4)] })
  expect(game.read()).toEqual([sound(1), sound(2), sound(3)])
  expect(game.read()).toEqual([])
  expect(chat.read()).toEqual([sound(4)])

  game.close()
  expect(thread.orders.at(-1)).toEqual({ id: 1 })
  thread.report({ id: 1, sounds: [sound(5)] })
  expect(threads.length).toBe(1)
})

it('tells when an app cannot be heard', async () => {
  const opening = open(10)
  threads[0].report({ id: 1, error: 'No such process' })
  await expect(opening).rejects.toThrow('No such process')
})

it('starts anew when the thread has failed', async () => {
  const opening = open(10)
  threads[0].report({ id: 1, isOpen: true })
  const game = await opening
  threads[0].emit('error', new Error('Crashed'))
  expect(() => game.read()).toThrow('Crashed')
  game.close()

  const again = open(10)
  threads[1].report({ id: 2, isOpen: true })
  expect((await again).read()).toEqual([])
})
