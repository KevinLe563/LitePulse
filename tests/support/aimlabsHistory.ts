import { mkdirSync, utimesSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/**
 * Saves results like Aimlabs, which has the file open for as long as it runs. Nobody has
 * documented the file, so this is only what it is believed to look like.
 */
export class AimlabsHistory {
  readonly file: string
  private readonly database: DatabaseSync

  /** @param home The player's folder on the computer. */
  constructor(home: string, journal: 'delete' | 'wal' = 'delete') {
    this.file = join(home, 'AppData/LocalLow/Statespace/aimlab_tb/klutch.bytes')
    mkdirSync(dirname(this.file), { recursive: true })
    this.database = new DatabaseSync(this.file)
    this.run(`PRAGMA journal_mode = ${journal}`)
    this.run(`CREATE TABLE TaskData (
      taskId INTEGER PRIMARY KEY, klutchId TEXT, createDate TEXT, taskName TEXT, score INTEGER,
      performance TEXT, playId INTEGER, startedAt TEXT, endedAt TEXT
    )`)
  }

  /** Adds the result of a task, with a lot of details about every shot in between. */
  add(taskName: string, startedAt: string, endedAt: string): void {
    const details = JSON.stringify(Array.from({ length: 3000 }, (_, i) => ({ shot: i })))
    this.database
      .prepare(`INSERT INTO TaskData VALUES (NULL, 'id', ?, ?, 1234, ?, ${2n ** 60n}, ?, ?)`)
      .run(endedAt, taskName, details, startedAt, endedAt)
    // On Windows, the file can look as if it had never changed while it is open.
    utimesSync(this.file, 0, 0)
  }

  run(command: string): void {
    this.database.exec(command)
  }

  close(): void {
    this.database.close()
  }
}
