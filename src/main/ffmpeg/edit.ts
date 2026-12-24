import type { Segment } from '../../shared/library.ts'
import { AUDIO_BITRATE, type VideoFormat } from '../../shared/quality.ts'
import { writeSafely } from '../files.ts'
import { type Encoder, encoderArgs } from './encoders.ts'
import type { Ffmpeg } from './ffmpeg.ts'

/**
 * Copies part of a video without encoding it again, which takes a fraction of a
 * second. Copying has to begin at a keyframe, so the file can hold up to a second
 * more than asked for, marked to be skipped by the player.
 */
export async function copyPart(ffmpeg: Ffmpeg, source: string, part: Segment, target: string) {
  const start = await findFrame(ffmpeg, source, part.start)
  await writeSafely(target, (file) =>
    ffmpeg.run([
      ...['-ss', `${start}`, '-i', source, '-t', `${part.end - start}`],
      ...['-map', '0:v', '-map', '0:a?', '-c', 'copy', '-movflags', '+faststart', file],
    ]),
  )
}

/**
 * Finds the start of the frame that is showing at some time. Players begin with the first
 * frame that they can show in full. So if a copy began in the middle of one, all of its
 * picture would be early, but not the sound.
 */
async function findFrame(ffmpeg: Ffmpeg, source: string, time: number): Promise<number> {
  const log = await ffmpeg.run([
    ...['-ss', `${time}`, '-i', source, '-t', '0.001'],
    ...['-map', '0:v', '-c', 'copy', '-f', 'framecrc', 'pipe:2'],
  ])
  const ticksPerSecond = Number(log.match(/^#tb 0: 1\/(\d+)/m)?.[1])
  const frames = [...log.matchAll(/^0, +-?\d+, +(-?\d+),/gm)]
  const before = frames.map(([, ticks]) => Number(ticks) / ticksPerSecond).filter((at) => at <= 0)
  if (before.length === 0) return time
  // Slightly earlier, because that frame would be lost if the time were rounded up.
  return Math.max(0, time + Math.max(...before) - 0.0005)
}

export interface JoinOptions {
  source: string
  parts: Segment[]
  hasAudio: boolean
  encoder: Encoder
  format: VideoFormat
  target: string
  onProgress?: (seconds: number) => void
  signal?: AbortSignal
}

/** Joins several parts of a video into one. This encodes the video again. */
export function joinParts(ffmpeg: Ffmpeg, options: JoinOptions) {
  const { source, parts, hasAudio, encoder, format, target, onProgress, signal } = options
  // Opening the file once per part lets FFmpeg jump to each part instead of reading everything.
  const inputs = parts.flatMap(({ start, end }) => [
    ...['-ss', `${start}`, '-t', `${end - start}`, '-i', source],
  ])
  const streams = parts.map((_, i) => (hasAudio ? `[${i}:v:0][${i}:a:0]` : `[${i}:v:0]`)).join('')
  const joined = hasAudio ? '[joined][sound]' : '[joined]'
  const concat = `${streams}concat=n=${parts.length}:v=1:a=${hasAudio ? 1 : 0}${joined}`

  return writeSafely(target, (file) =>
    ffmpeg.run(
      [
        ...inputs,
        ...['-filter_complex', `${concat};[joined]format=nv12[video]`, '-map', '[video]'],
        ...encoderArgs(encoder, format),
        ...(hasAudio ? ['-map', '[sound]', '-c:a', 'aac', '-b:a', `${AUDIO_BITRATE}k`] : []),
        // The parts don't share one grid of frame times. Rounding would move the picture.
        ...['-fps_mode', 'vfr', '-enc_time_base:v', '1/90000', '-movflags', '+faststart', file],
      ],
      { onProgress, signal },
    ),
  )
}

/** Saves one frame of a video as a small picture. */
export function savePicture(ffmpeg: Ffmpeg, source: string, time: number, target: string) {
  return writeSafely(target, (file) =>
    ffmpeg.run([
      ...['-ss', `${time}`, '-i', source, '-frames:v', '1'],
      ...['-vf', 'scale=640:-2', '-q:v', '4', file],
    ]),
  )
}

/** Rebuilds the index of a recording that was cut short, for example by a power cut. */
export function repair(ffmpeg: Ffmpeg, file: string) {
  return writeSafely(file, (repaired) =>
    ffmpeg.run(['-i', file, '-map', '0', '-c', 'copy', '-movflags', '+faststart', repaired]),
  )
}
