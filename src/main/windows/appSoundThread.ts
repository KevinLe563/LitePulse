import type { Worker } from 'node:worker_threads'
import type { Sound, SoundDevice } from '../recording/computerSound.ts'

/** Asks to listen to a process, or to stop that if there is no process. */
export interface Order {
  id: number
  process?: number
}

export type Report =
  { id: number; isOpen: true } | { id: number; sounds: Sound[] } | { id: number; error: string }

interface App {
  sounds: Sound[]
  error?: Error
  onOpen: () => void
  onError: (error: Error) => void
}

/** Listens to processes through `appSoundWorker.ts`, which starts when it is first needed. */
export function createAppSound(startWorker: () => Worker) {
  let worker: Worker | undefined
  let lastId = 0
  const apps = new Map<number, App>()

  const fail = (app: App, error: Error) => {
    app.error = error
    app.onError(error)
  }

  function start(): Worker {
    const started = startWorker()
    // It doesn't keep LitePulse open.
    started.unref()
    started.on('message', (report: Report) => {
      const app = apps.get(report.id)
      if (!app) return
      if ('sounds' in report) app.sounds.push(...report.sounds)
      else if ('error' in report) fail(app, new Error(report.error))
      else app.onOpen()
    })
    started.on('error', (error) => {
      worker = undefined
      for (const app of apps.values()) fail(app, error as Error)
    })
    return started
  }

  return async (process: number): Promise<SoundDevice> => {
    worker ??= start()
    const thread = worker
    const id = ++lastId
    const { promise, resolve, reject } = Promise.withResolvers<void>()
    const app: App = { sounds: [], onOpen: resolve, onError: reject }
    apps.set(id, app)
    thread.postMessage({ id, process } satisfies Order)
    try {
      await promise
    } catch (error) {
      apps.delete(id)
      throw error
    }

    function read() {
      if (app.error) throw app.error
      return app.sounds.splice(0)
    }
    function close() {
      apps.delete(id)
      if (!app.error) thread.postMessage({ id } satisfies Order)
    }
    return { read, close }
  }
}
