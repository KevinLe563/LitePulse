import type { OnSound } from './recorder.ts'

/** How often to check whether the player has switched to other headphones, in milliseconds. */
const LOOK_INTERVAL = 2000
/** How often to take what has been played, in milliseconds. */
const READ_INTERVAL = 100

/** Speakers, headphones and everything else that plays sound. */
export interface SoundDevices {
  /** The devices to listen to: the default one, and any other that the game plays on. */
  find(gameProcess: number): string[]
  /** Starts listening to a device. */
  open(id: string): SoundDevice
}

export interface SoundDevice {
  /** Takes what has been played since the last time. Throws when the device is gone. */
  read(): Iterable<{ pcm: Int16Array; heardAt: number }>
  close(): void
}

interface ListenOptions {
  devices: SoundDevices
  gameProcess: number
  /** Gets the sound of each device by itself. */
  onSound: OnSound
  /** Called when something can't be heard, and again when that is over. */
  onProblem: (hasProblem: boolean) => void
  log: (message: string, details?: unknown) => void
}

/** Listens to what the computer plays, and returns a function to stop that. */
export function listenToComputer(options: ListenOptions): () => void {
  const { devices, gameProcess, onSound, onProblem, log } = options
  const open = new Map<string, SoundDevice>()
  let problem = ''

  const close = (id: string) => {
    open.get(id)?.close()
    open.delete(id)
  }

  /** Opens the devices that are needed now, and closes the others. */
  const look = () => {
    const errors: unknown[] = []
    try {
      const needed = devices.find(gameProcess)
      for (const id of open.keys()) if (!needed.includes(id)) close(id)
      for (const id of needed) {
        if (open.has(id)) continue
        try {
          open.set(id, devices.open(id))
          log(`Listening to ${id}`)
        } catch (error) {
          errors.push(error)
        }
      }
    } catch (error) {
      errors.push(error)
    }

    const reason = errors.join('\n')
    if (reason === problem) return
    problem = reason
    if (reason) log("Can't record computer audio", reason)
    onProblem(reason !== '')
  }

  const read = () => {
    let isGone = false
    for (const [id, device] of open) {
      try {
        for (const { pcm, heardAt } of device.read()) onSound(id, pcm, heardAt)
      } catch (error) {
        log(`Lost ${id}`, error)
        close(id)
        isGone = true
      }
    }
    if (isGone) look()
  }

  look()
  const timers = [setInterval(look, LOOK_INTERVAL), setInterval(read, READ_INTERVAL)]
  return () => {
    for (const timer of timers) clearInterval(timer)
    for (const id of open.keys()) close(id)
  }
}
