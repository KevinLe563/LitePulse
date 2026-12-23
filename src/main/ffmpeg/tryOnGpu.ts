import type { Ffmpeg } from './ffmpeg.ts'

/** A broken graphics driver can hang. A computer that has just started only needs some time. */
const TIMEOUT = 60_000

/**
 * Finds out whether something works on this computer's graphics card. With `hwupload`,
 * test frames get there in the same form as captured ones. Resolves with what FFmpeg
 * logged, or with nothing if it failed.
 */
export function tryOnGpu(ffmpeg: Ffmpeg, args: string[]): Promise<string | undefined> {
  const device = ['-init_hw_device', 'd3d11va=gpu,RTV=1', '-filter_hw_device', 'gpu']
  const signal = AbortSignal.timeout(TIMEOUT)
  return ffmpeg.run([...device, ...args, '-f', 'null', '-'], { signal }).catch(() => undefined)
}
