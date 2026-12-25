import { setImmediate as handleMessages } from 'node:timers/promises'
import { parentPort } from 'node:worker_threads'
import koffi from 'koffi'
import { now } from '../clock.ts'
import type { Sound, SoundDevice } from '../recording/computerSound.ts'
import { createProcessOpener } from './appSound.ts'
import type { Order, Report } from './appSoundThread.ts'
import { loadAudioApi } from './audioApi.ts'
import { listen } from './listen.ts'

/** Look for new sound after this long, even if Windows doesn't tell. In milliseconds. */
const LONGEST_WAIT = 20
/** How often to hand over what has been heard, in seconds. */
const REPORT_INTERVAL = 0.05
/** Goes before everything that isn't as urgent. */
const TIME_CRITICAL = 15

/*
 * Listens to apps on a thread of its own. Windows only keeps the last 30 ms of an app's
 * sound, and the rest of LitePulse is busy for longer than that now and then.
 */

const kernel32 = koffi.load('kernel32.dll')
const wait = kernel32.func('uint32_t __stdcall WaitForSingleObject(void *event, uint32_t timeout)')
const createEvent = kernel32.func(
  'void * __stdcall CreateEventW(void *security, int32_t isManual, int32_t isSet, void *name)',
)
const getThread = kernel32.func('void * __stdcall GetCurrentThread()')
kernel32.func('int32_t __stdcall SetThreadPriority(void *thread, int32_t priority)')(
  getThread(),
  TIME_CRITICAL,
)
koffi.load('ole32.dll').func('int32_t __stdcall CoInitializeEx(void *reserved, uint32_t mode)')(
  null,
  0,
)

const audio = loadAudioApi()
const openProcess = createProcessOpener()
/** Windows sets this when any of the apps has new sound. */
const hasSound = createEvent(null, 0, 0, null)

const open = new Map<number, { device: SoundDevice; sounds: Sound[] }>()
/** What was closed before it was open. */
const closed = new Set<number>()
const report = (message: Report) => parentPort?.postMessage(message)

parentPort?.on('message', async ({ id, process }: Order) => {
  if (process === undefined) {
    if (open.has(id)) close(id)
    else closed.add(id)
    return
  }
  try {
    const device = listen(audio, await openProcess(process), hasSound)
    if (closed.delete(id)) return device.close()
    open.set(id, { device, sounds: [] })
    report({ id, isOpen: true })
    work()
  } catch (error) {
    closed.delete(id)
    report({ id, error: String(error) })
  }
})

function close(id: number): void {
  open.get(id)?.device.close()
  open.delete(id)
}

let isWorking = false
async function work() {
  if (isWorking) return
  isWorking = true
  let reportedAt = now()
  while (open.size > 0) {
    wait(hasSound, LONGEST_WAIT)
    for (const [id, { device, sounds }] of open) {
      try {
        sounds.push(...device.read())
      } catch (error) {
        close(id)
        report({ id, error: String(error) })
      }
    }
    if (now() - reportedAt > REPORT_INTERVAL) {
      reportedAt = now()
      for (const [id, { sounds }] of open) {
        if (sounds.length > 0) report({ id, sounds: sounds.splice(0) })
      }
    }
    await handleMessages()
  }
  isWorking = false
}
