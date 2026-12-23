import { randomUUID } from 'node:crypto'
import { rename, rm } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

/** Matches the names that `writeSafely` gives to files it is still writing. */
export const TEMPORARY_NAME = /^\.[0-9a-f-]{36}\.\w+$/

/**
 * Writes to a temporary file and then puts it in place, so that a crash or a
 * failure halfway never leaves a broken file behind.
 */
export async function writeSafely(target: string, write: (file: string) => Promise<unknown>) {
  const temporary = join(dirname(target), `.${randomUUID()}${extname(target)}`)
  try {
    await write(temporary)
    await replace(temporary, target)
  } finally {
    await rm(temporary, { force: true })
  }
}

/** Virus scanners on Windows can hold on to a file for a moment, so a refusal is not final. */
async function replace(from: string, to: string, attempts = 6): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await rename(from, to)
    } catch (error) {
      const { code = '' } = error as NodeJS.ErrnoException
      if (attempt === attempts || !['EPERM', 'EACCES', 'EBUSY'].includes(code)) throw error
      await sleep(50 * attempt)
    }
  }
}
