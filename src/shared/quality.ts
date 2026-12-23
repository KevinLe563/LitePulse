import type { Settings } from './settings.ts'

export interface VideoFormat {
  width: number
  height: number
  fps: number
  quality: Settings['quality']
}

/** Megabits per second for 1080p at 60 frames per second. */
const BITRATES: Record<Settings['quality'], number> = { small: 6, balanced: 12, high: 20 }

/** Kilobits per second. */
export const AUDIO_BITRATE = 160

/** In kilobits per second. A small picture needs relatively more than a big one. */
export function videoBitrate({ width, height, fps, quality }: VideoFormat): number {
  const pixels = (width * height) / (1920 * 1080)
  return Math.round(BITRATES[quality] * 1000 * pixels ** 0.75 * (fps / 60) ** 0.5)
}

/** How much an hour of a widescreen game takes with these settings, in bytes. */
export function bytesPerHour({ maxHeight, fps, quality }: Settings): number {
  const video = videoBitrate({ width: (maxHeight * 16) / 9, height: maxHeight, fps, quality })
  return ((video + AUDIO_BITRATE) * 1000 * 3600) / 8
}
