import type { Segment } from '../../shared/library.ts'
import { AUDIO_BITRATE, type VideoFormat } from '../../shared/quality.ts'
import { writeSafely } from '../files.ts'
import { type Encoder, encoderArgs } from './encoders.ts'
import type { Ffmpeg } from './ffmpeg.ts'

/**
 * Copies part of a video without encoding it again, which takes a fraction of a
 * second. Copying has to begin at a keyframe, so the file can hold up to a second
 * more than asked for, marked to be skipped by the player.
 *
 * @returns What has been copied. That begins with a whole frame, so slightly before `part`.
 */
export async function copyPart(
  ffmpeg: Ffmpeg,
  source: string,
  part: Segment,
  target: string,
): Promise<Segment> {
  const start = await findFrame(ffmpeg, source, part.start)
  await writeSafely(target, (file) =>
    ffmpeg.run([
      ...['-ss', seconds(start), '-i', source, '-t', seconds(part.end - start)],
      ...['-map', '0:v', '-map', '0:a?', '-c', 'copy', '-movflags', '+faststart', file],
    ]),
  )
  return { start, end: part.end }
}

/**
 * Finds the start of the frame that is showing at some time. Players begin with the first
 * frame that they can show in full. So if a copy began in the middle of one, all of its
 * picture would be early, but not the sound.
 */
async function findFrame(ffmpeg: Ffmpeg, source: string, time: number): Promise<number> {
  const log = await ffmpeg.run([
    ...['-ss', seconds(time), '-i', source, '-t', '0.001'],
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
    ...['-ss', seconds(start), '-t', seconds(end - start), '-i', source],
  ])

  return writeSafely(target, (file) =>
    ffmpeg.run(
      [
        ...inputs,
        // Windows has a limit for the length of a command, which many parts could exceed.
        ...['-/filter_complex', 'pipe:0', '-map', '[video]'],
        ...encoderArgs(encoder, format),
        ...(hasAudio ? ['-map', '[sound]', '-c:a', 'aac', '-b:a', `${AUDIO_BITRATE}k`] : []),
        // The parts don't share one grid of frame times. Rounding would move the picture.
        ...['-fps_mode', 'vfr', '-enc_time_base:v', '1/90000', '-movflags', '+faststart', file],
      ],
      { input: joinFilters(parts, hasAudio), onProgress, signal },
    ),
  )
}

/**
 * Filters that put the inputs behind each other. Each of them takes up exactly as many seconds
 * as it should, so everything in the video happens when it should.
 *
 * `concat` has to guess how long the last frame of a part is shown, and shifts what comes after
 * it by up to a frame. Only the end of the sound is certain. So the frames come twice as fast
 * at first, which makes each part as long as its sound, and get their real times afterwards.
 */
function joinFilters(parts: Segment[], hasAudio: boolean): string {
  let total = 0
  const earlier: string[] = []
  const takes = parts.map(({ start, end }, i) => {
    const length = end - start
    // The frames of a part are all in the first half of its time.
    if (i > 0) {
      const before = parts[i - 1].end - parts[i - 1].start
      earlier.push(`-${seconds(before)}*gte(T,${seconds(total - before / 4)})`)
    }
    total += length
    const sound = hasAudio
      ? `[${i}:a:0]${EVEN_SOUND},apad=whole_dur=${seconds(length)}`
      : 'anullsrc=channel_layout=stereo:sample_rate=48000'
    return `[${i}:v:0]setpts=PTS/2[v${i}];${sound},atrim=end=${seconds(length)}[a${i}]`
  })
  const streams = parts.map((_, i) => `[v${i}][a${i}]`).join('')
  const times = `setpts='if(N,2*T${earlier.join('')},0)/TB'`

  return [
    ...takes,
    `${streams}concat=n=${parts.length}:v=1:a=1[joined][sound]`,
    `[joined]${times},format=nv12[video]`,
    ...(hasAudio ? [] : ['[sound]anullsink']),
  ].join(';')
}

/** Sound from any file, as a stereo track without gaps that starts at 0. */
const EVEN_SOUND = 'aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo'

/**
 * Puts recordings behind each other without encoding them again. They have to be made in the
 * same way. Of each one, only the first `length` seconds are used.
 */
export function joinFiles(
  ffmpeg: Ffmpeg,
  files: Array<{ path: string; length: number }>,
  target: string,
) {
  const list = files.flatMap(({ path, length }) => [
    `file 'file:${path.replaceAll("'", "'\\''")}'`,
    ...['inpoint 0', `outpoint ${seconds(length)}`],
  ])
  const input = ['-f', 'concat', '-safe', '0', '-protocol_whitelist', 'file,pipe', '-i', 'pipe:0']
  return writeSafely(target, (file) =>
    ffmpeg.run([...input, '-map', '0', '-c', 'copy', file], { input: list.join('\n') }),
  )
}

/** Saves one frame of a video as a small picture. */
export function savePicture(ffmpeg: Ffmpeg, source: string, time: number, target: string) {
  return writeSafely(target, (file) =>
    ffmpeg.run([
      ...['-ss', seconds(time), '-i', source, '-frames:v', '1'],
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

/** FFmpeg doesn't understand very small numbers the way JavaScript writes them. */
function seconds(time: number): string {
  return time.toFixed(6)
}
