import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app } from 'electron'
// This decides where the app keeps its files, so it has to come first.
import './windows/store.ts'

const MAX_SIZE = 1024 ** 2

export const LOG_FILE = join(app.getPath('userData'), 'logs', 'litepulse.log')

/** Starts a new log file when the old one has become large. */
export function openLog(): void {
  mkdirSync(dirname(LOG_FILE), { recursive: true })
  if (existsSync(LOG_FILE) && statSync(LOG_FILE).size > MAX_SIZE) {
    renameSync(LOG_FILE, LOG_FILE.replace('.log', '.old.log'))
  }
}

export function log(message: string, details?: unknown): void {
  const text = details instanceof Error ? (details.stack ?? details.message) : details
  const lines = [`${new Date().toISOString()} ${message}`, ...(text ? [`${text}`] : [])]
  if (!app.isPackaged) console.log(lines.join('\n'))
  try {
    appendFileSync(LOG_FILE, `${lines.join('\n')}\n`)
  } catch {
    // Nothing is worth stopping a recording for, least of all the log.
  }
}
