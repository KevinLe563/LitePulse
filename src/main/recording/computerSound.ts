import type { SoundApp } from '../../shared/soundApps.ts'
import type { OnSound } from './recorder.ts'
import type { SoundChoice } from './soundApps.ts'

/** How often to check whether the player has switched to other headphones, in milliseconds. */
const LOOK_INTERVAL = 2000
/** How often to take what has been played, in milliseconds. */
const READ_INTERVAL = 100

/** Speakers, headphones and everything else that plays sound. */
export interface SoundDevices {
  /**
   * The devices to listen to: the default one, and any other that the game plays on. If the
   * player leaves something out, each app that is still heard counts as a device.
   */
  find(gameProcess: number, choice: SoundChoice): string[]
  /** Starts listening to a device. */
  open(id: string): SoundDevice | Promise<SoundDevice>
  /** The apps that can be left out. This doesn't work in every version of Windows. */
  listApps(leftOut: string[]): SoundApp[] | undefined
}

/** A piece of sound, and the time at which it began. */
export interface Sound {
  pcm: Int16Array
  heardAt: number
}

export interface SoundDevice {
  /** Takes what has been played since the last time. Throws when the device is gone. */
  read(): Iterable<Sound>
  close(): void
}

interface ListenOptions {
  devices: SoundDevices
  gameProcess: number
  /** What the player wants to hear at the moment. */
  choice: () => SoundChoice
  /** Gets the sound of each device by itself. */
  onSound: OnSound
  /** Called when something can't be heard, and again when that is over. */
  onProblem: (hasProblem: boolean) => void
  log: (message: string, details?: unknown) => void
}

/** Listens to what the computer plays, and returns a function to stop that. */
export function listenToComputer(options: ListenOptions): () => void {
  const { devices, gameProcess, choice, onSound, onProblem, log } = options
  const open = new Map<string, SoundDevice>()
  let problem = ''
  let isLooking = false
  let isStopped = false

  const close = (id: string) => {
    open.get(id)?.close()
    open.delete(id)
  }

  /** Opens the devices that are needed now, and closes the others. */
  const look = async () => {
    if (isLooking || isStopped) return
    isLooking = true
    const errors: unknown[] = []
    try {
      const needed = devices.find(gameProcess, choice())
      for (const id of open.keys()) if (!needed.includes(id)) close(id)
      for (const id of needed) {
        if (open.has(id)) continue
        try {
          const device = await devices.open(id)
          if (isStopped) return device.close()
          open.set(id, device)
          log(`Listening to ${id}`)
        } catch (error) {
          errors.push(error)
        }
      }
    } catch (error) {
      errors.push(error)
    } finally {
      isLooking = false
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
    isStopped = true
    for (const timer of timers) clearInterval(timer)
    for (const id of open.keys()) close(id)
  }
}
