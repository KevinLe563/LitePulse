import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { inspect } from 'node:util'
import type { GameEvent } from '../../../shared/events.ts'
import type { EventDetector, RgbImage } from '../detector.ts'

/** Where Aimlabs keeps what belongs to the player. */
const FOLDER = join(homedir(), 'AppData/LocalLow/Statespace/aimlab_tb')

/** The file can be in the middle of a change, but not this many times in a row. */
const MAX_FAILURES = 5
/** Clocks and the times in the file aren't exact. In milliseconds. */
const TOLERANCE = 2000

/** The part of a result that says which task it was, and when. */
interface Result {
  row: bigint
  taskName?: unknown
  startedAt?: unknown
  endedAt?: unknown
  createDate?: unknown
}

/** Finds the tasks that the player has finished, in the results that Aimlabs saves. */
export class TaskHistory implements EventDetector {
  private readonly folder: string
  private readonly files = new Map<string, ResultsFile>()
  /** The ones that have had a new result. */
  private readonly used = new Set<ResultsFile>()

  constructor(folder = FOLDER) {
    this.folder = folder
  }

  look(_image: RgbImage, _time: number, now: number): GameEvent[] {
    const isFirst = this.files.size === 0
    for (const file of this.findFiles()) {
      // Whatever is in a file that has just been added is new. Old results in it are left out by
      // their time.
      if (!this.files.has(file)) this.files.set(file, new ResultsFile(file, !isFirst))
    }
    return this.collect((file) => file.look(now))
  }

  flush(): GameEvent[] {
    // Only somebody who has never finished a task has no results after playing.
    if (![...this.files.values()].some((file) => file.hasContent())) {
      throw new Error(`Aimlabs has saved no results in ${this.folder}`)
    }
    return this.collect((file) => file.flush())
  }

  /** A file that can't be read is no problem if the player uses another one. */
  private collect(find: (file: ResultsFile) => GameEvent[]): GameEvent[] {
    const events: GameEvent[] = []
    let problem: unknown
    for (const file of this.files.values()) {
      try {
        const found = find(file)
        events.push(...found)
        if (found.length > 0) this.used.add(file)
      } catch (error) {
        if (this.used.size === 0 || this.used.has(file)) problem = error
      }
    }
    if (problem && events.length === 0) throw problem
    return events
  }

  /** Every account on this computer has a file of its own. There used to be one for all. */
  private findFiles(): string[] {
    const accounts = join(this.folder, 'Users')
    const names = existsSync(accounts) ? readdirSync(accounts) : []
    return [
      join(this.folder, 'klutch.bytes'),
      ...names.map((name) => join(accounts, name, 'LocalDB/Klutch.bytes')),
    ]
  }
}

/** The results of one account. This is an ordinary SQLite database. */
class ResultsFile {
  private readonly file: string
  /** The last result that has been dealt with. */
  private known: bigint | undefined
  /** How many changes the file had seen by the last look, and by the time it was read. */
  private changes = 0
  private readChanges: number | undefined
  private failures = 0
  /** When the video began, in milliseconds since 1970. */
  private videoStart = 0

  constructor(file: string, isNew: boolean) {
    this.file = file
    if (isNew) this.known = 0n
  }

  look(now: number): GameEvent[] {
    this.videoStart = Date.now() - now * 1000
    let results: Result[] = []
    try {
      if (this.hasLog() || this.hasChanged()) results = this.readNew()
      this.failures = 0
    } catch (error) {
      this.failures++
      if (this.failures >= MAX_FAILURES) throw error
    }
    return results.flatMap((result) => this.toEvents(result))
  }

  flush(): GameEvent[] {
    return this.readNew().flatMap((result) => this.toEvents(result))
  }

  /** Whether there is something in the file, or in another one that belongs to it. */
  hasContent(ending = ''): boolean {
    return Boolean(statSync(`${this.file}${ending}`, { throwIfNoEntry: false })?.size)
  }

  /**
   * New results can go to a log next to the file first. Then SQLite makes sure that others can
   * read them at any time.
   */
  private hasLog(): boolean {
    return this.hasContent('-wal')
  }

  /** Whether something has been saved since the last time, and nothing is being saved now. */
  private hasChanged(): boolean {
    const before = this.changes
    this.changes = this.countChanges()
    return this.changes === before && this.changes !== this.readChanges
  }

  /**
   * SQLite counts the changes in the file itself. Windows doesn't always update the time of the
   * last one while a program has the file open.
   */
  private countChanges(): number {
    if (!this.hasContent()) return 0
    const bytes = Buffer.alloc(4)
    const file = openSync(this.file, 'r')
    readSync(file, bytes, 0, bytes.length, 24)
    closeSync(file)
    return bytes.readUInt32BE()
  }

  /** The results that have been saved since the last time, or none the first time. */
  private readNew(): Result[] {
    if (!this.hasContent()) {
      // The player has never finished a task, so even the first one will be new.
      this.known ??= 0n
      return []
    }
    const address = pathToFileURL(this.file)
    // Without a log, Aimlabs couldn't save anything while somebody reads the file, unless that
    // is done without locking it.
    if (!this.hasLog()) address.search = '?immutable=1'
    const database = new DatabaseSync(address, { readOnly: true })
    try {
      const last = database.prepare('SELECT max(rowid) AS row FROM TaskData')
      const next = database.prepare('SELECT *, rowid AS row FROM TaskData WHERE rowid > ?')
      last.setReadBigInts(true)
      next.setReadBigInts(true)
      const { known } = this
      const { row } = last.get() as { row: bigint | null }
      const results = known === undefined ? [] : (next.all(known) as unknown as Result[])
      this.known = row ?? 0n
      this.readChanges = this.changes
      return results
    } finally {
      database.close()
    }
  }

  private toEvents(result: Result): GameEvent[] {
    const { taskName, startedAt, endedAt, createDate } = result
    const end = timeOf(endedAt) ?? Date.now()
    // Aimlabs also adds results from the player's other computers.
    if (end < this.videoStart) return []
    const start = timeOf(startedAt) ?? timeOf(createDate)
    if (start === undefined) {
      const details = inspect(result, {
        maxStringLength: 100,
        breakLength: Number.POSITIVE_INFINITY,
      })
      throw new Error(`Aimlabs has saved a task in an unknown way: ${details}`)
    }
    const inVideo = (time: number) => Math.max(0, (time - this.videoStart) / 1000)
    return [{ kind: 'task', time: inVideo(start), end: inVideo(end), name: nameOf(taskName) }]
  }
}

/**
 * Turns a date into milliseconds since 1970. Some dates don't say if they are in local time or
 * not. As the task has just been finished, it is the later one that isn't in the future.
 */
function timeOf(date: unknown): number | undefined {
  const times = ['', 'Z', ' UTC']
    .map((zone) => Date.parse(`${date}${zone}`))
    .filter((time) => time > 0 && time < Date.now() + TOLERANCE)
  return times.length > 0 ? Math.max(...times) : undefined
}

/**
 * The tasks that come with the game are called "gridshot" and so on. Others are something like
 * "CsLevel.Author.Long nam.AB12CD", with only the first eight letters of their name.
 */
function nameOf(task: unknown): string | undefined {
  const text = `${task ?? ''}`
  const [, start] = text.match(/^CsLevel\.[^.]*\.(.+)\.[^.]*$/) ?? []
  const name = start?.length === 8 ? `${start.trimEnd()}…` : (start ?? text)
  // It can end up in the name of a file.
  const clean = name
    .replace(/\p{Cc}/gu, '')
    .trim()
    .slice(0, 60)
  return clean ? clean[0].toUpperCase() + clean.slice(1) : undefined
}
