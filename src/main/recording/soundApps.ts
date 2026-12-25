import { GAMES } from '../../shared/games.ts'
import { appIdOf, type SoundApp, soundApp } from '../../shared/soundApps.ts'

/** A program that is running. */
export interface Process {
  /** The name of its file, such as "Spotify.exe". */
  name: string
  processId: number
  /** The program that has started it. */
  parentId: number
}

/** Shows web pages inside of other apps, and plays their sound. */
const WEB_VIEW = 'msedgewebview2'
/** Parts of Windows, which make a sound now and then. Nobody would know what they are. */
const PARTS_OF_WINDOWS = ['svchost', 'explorer', 'shellexperiencehost', 'searchhost', 'rundll32']

interface Choice {
  processes: Process[]
  /** The ones in the volume mixer of Windows. */
  playing: number[]
  game: number
  /** The IDs of the apps that the player doesn't want to hear. */
  leftOut: string[]
}

/**
 * Picks the programs to listen to, so that everything is heard once, except for the apps
 * that are left out. Listening to a program includes all programs that it has started.
 */
export function chooseProcesses({ processes, playing, game, leftOut }: Choice): number[] {
  const family = new Family(processes)
  const others = playing.filter((id) => id !== game && family.has(id))
  const isLeftOut = (id: number) => leftOut.includes(family.appOf(id))
  // The game may have been started by one of the other programs. It is always heard by itself.
  const alone = [game, ...others.filter(isLeftOut)]
  const wanted = others.filter(
    (id) => !isLeftOut(id) && !alone.some((other) => family.isAncestor(id, other)),
  )
  const chosen = [game, ...wanted]
  return chosen.filter((id) => !chosen.some((other) => family.isAncestor(other, id)))
}

/** The apps that the player can leave out: all that play sound, and all that are left out. */
export function listSoundApps(processes: Process[], playing: number[], leftOut: string[]) {
  const family = new Family(processes)
  const own = family.appOf(process.pid)
  const hidden = [
    own,
    ...PARTS_OF_WINDOWS,
    ...Object.values(GAMES).map((it) => appIdOf(it.process)),
  ]
  const heard = playing.filter((id) => family.has(id)).map((id) => family.appOf(id))
  const ids = new Set([...leftOut, ...heard.filter((id) => !hidden.includes(id))])
  return [...ids]
    .map((id): SoundApp => soundApp(id))
    .toSorted((a, b) => a.name.localeCompare(b.name))
}

/** Knows which program has started which. */
class Family {
  private readonly processes: Map<number, Process>

  constructor(processes: Process[]) {
    this.processes = new Map(processes.map((process) => [process.processId, process]))
  }

  has(id: number): boolean {
    // This is Windows itself.
    return id !== 0 && this.processes.has(id)
  }

  appOf(id: number): string {
    const names = [id, ...this.ancestors(id)].map((id) => appIdOf(this.processes.get(id)?.name))
    return names.find((name) => name !== WEB_VIEW) ?? WEB_VIEW
  }

  isAncestor(ancestor: number, id: number): boolean {
    return this.ancestors(id).includes(ancestor)
  }

  private ancestors(id: number): number[] {
    const found: number[] = []
    let next = this.processes.get(id)?.parentId
    // Windows gives the numbers of old programs to new ones, so this can go round in circles.
    while (next !== undefined && next !== id && this.has(next) && !found.includes(next)) {
      found.push(next)
      next = this.processes.get(next)?.parentId
    }
    return found
  }
}
