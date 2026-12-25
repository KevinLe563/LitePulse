import { spawnSync } from 'node:child_process'
import type { TestApp } from './testApp.ts'

/** The file that would be pasted. */
export function copiedFile(app: TestApp): Promise<string> | string {
  if (process.platform !== 'win32') return app.evaluate(({ clipboard }) => clipboard.readText())
  const command = '(Get-Clipboard -Format FileDropList).FullName'
  const options = { encoding: 'utf8' } as const
  return spawnSync('powershell', ['-NoProfile', '-Command', command], options).stdout.trim()
}
