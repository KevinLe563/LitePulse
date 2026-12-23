import type { Segment } from '../../shared/library.ts'
import type { Settings } from '../../shared/settings.ts'
import { writeSafely } from '../files.ts'
import { type Encoder, encoderArgs } from './encoders.ts'
import type { Ffmpeg } from './ffmpeg.ts'

/**
 * Copies part of a video without encoding it again, which takes a fraction of a
 * second. Copying has to begin at a keyframe, so the file can hold up to a second
 * more than asked for, marked to be skipped by the player.
 */
export function copyPart(ffmpeg: Ffmpeg, source: string, part: Segment, target: string) {
  return writeSafely(target, (file) =>
    ffmpeg.run([
      ...['-ss', `${part.start}`, '-i', source, '-t', `${part.end - part.start}`],
      ...['-map', '0:v', '-map', '0:a?', '-c', 'copy', '-movflags', '+faststart', file],
    ]),
  )
}

export interface JoinOptions {
  source: string
  parts: Segment[]
  hasAudio: boolean
  encoder: Encoder
  format: { width: number; height: number; fps: number; quality: Settings['quality'] }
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
        ...(hasAudio ? ['-map', '[sound]', '-c:a', 'aac', '-b:a', '160k'] : []),
        ...['-fps_mode', 'vfr', '-movflags', '+faststart', file],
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
