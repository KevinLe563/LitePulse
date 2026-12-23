import { existsSync } from 'node:fs'
import { join } from 'node:path'

const PROGRAM = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'

/**
 * Finds FFmpeg: next to the installed app, or in `vendor` after `npm run ffmpeg`.
 * `LITEPULSE_FFMPEG` can point to another copy during development.
 */
export function ffmpegPath(): string {
  const { LITEPULSE_FFMPEG } = process.env
  if (LITEPULSE_FFMPEG) return LITEPULSE_FFMPEG
  const installed = process.resourcesPath && join(process.resourcesPath, 'ffmpeg', PROGRAM)
  if (installed && existsSync(installed)) return installed
  const local = join(process.cwd(), 'vendor', 'ffmpeg', PROGRAM)
  return existsSync(local) ? local : PROGRAM
}
