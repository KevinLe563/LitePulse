import type { Segment } from '../../shared/library.ts'
import { FADE } from '../../shared/montage.ts'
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

/** A part of a file that becomes a part of a new video. */
export interface Take extends Segment {
  source: string
  hasAudio: boolean
}

/** A song in the background. */
export interface Music {
  source: string
  /** When it begins, in seconds of the video. Negative if its first seconds are left out. */
  start: number
  /** From 0 to 1. */
  volume: number
}

export interface JoinOptions {
  parts: Take[]
  /** How loud the parts are, from 0 to 1. */
  volume?: number
  music?: Music
  encoder: Encoder
  format: VideoFormat
  target: string
  onProgress?: (seconds: number) => void
  signal?: AbortSignal
}

/** Joins several parts of one or more videos into a new one. This encodes them again. */
export function joinParts(ffmpeg: Ffmpeg, options: JoinOptions) {
  const { parts, music, encoder, format, target, onProgress, signal } = options
  // Opening the file once per part lets FFmpeg jump to each part instead of reading everything.
  const inputs = parts.flatMap(({ source, start, end }) => [
    ...['-ss', seconds(start), '-t', seconds(end - start), '-i', source],
  ])
  if (music) inputs.push('-ss', seconds(Math.max(0, -music.start)), '-i', music.source)
  const hasAudio = music !== undefined || parts.some((part) => part.hasAudio)
  const bitrate = music ? MUSIC_BITRATE : AUDIO_BITRATE

  return writeSafely(target, (file) =>
    ffmpeg.run(
      [
        ...inputs,
        // Windows has a limit for the length of a command, which many parts could exceed.
        ...['-/filter_complex', 'pipe:0', '-map', '[video]'],
        ...encoderArgs(encoder, format),
        ...(hasAudio ? ['-map', '[sound]', '-c:a', 'aac', '-b:a', `${bitrate}k`] : []),
        // The parts don't share one grid of frame times. Rounding would move the picture.
        ...['-fps_mode', 'vfr', '-enc_time_base:v', '1/90000', '-movflags', '+faststart', file],
      ],
      { input: joinFilters(options, hasAudio), onProgress, signal },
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
function joinFilters({ parts, volume = 1, music, format }: JoinOptions, hasAudio: boolean): string {
  const { width, height, fps } = format
  const isMixed = parts.some(({ source }) => source !== parts[0].source)
  // Videos from different files can have different sizes. The smaller ones get larger.
  const fit = isMixed
    ? `,scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${width}:${height}:-1:-1,setsar=1,format=yuv420p`
    : ''

  let total = 0
  const earlier: string[] = []
  const takes = parts.map(({ start, end, hasAudio }, i) => {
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
    return `[${i}:v:0]setpts=PTS/2${fit}[v${i}];${sound},atrim=end=${seconds(length)}[a${i}]`
  })
  const streams = parts.map((_, i) => `[v${i}][a${i}]`).join('')
  const times = `setpts='if(N,2*T${earlier.join('')},0)/TB'`

  return [
    ...takes,
    `${streams}concat=n=${parts.length}:v=1:a=1[joined][heard]`,
    ...(isMixed
      ? [
          // With different frame rates, the encoder isn't told any, and then it can't tell how
          // much each frame may take. A single blank frame has one, and its place is taken by
          // the real ones.
          `[joined]${times}[frames]`,
          `color=size=${width}x${height}:rate=${fps},format=yuv420p,trim=end_frame=1[blank]`,
          '[blank][frames]blend=all_mode=normal:all_opacity=0,format=nv12[video]',
        ]
      : [`[joined]${times},format=nv12[video]`]),
    ...(!hasAudio
      ? ['[heard]anullsink']
      : music
        ? [`[heard]volume=${volume}[parts]`, ...musicFilters(music, parts.length, total)]
        : [`[heard]volume=${volume}[sound]`]),
  ].join(';')
}

/** Sound from any file, as a stereo track without gaps that starts at 0. */
const EVEN_SOUND = 'aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo'
/** In kilobits per second. A song needs more than a game. */
const MUSIC_BITRATE = 256

/** Filters that put a song below the sound of the parts. */
function musicFilters({ start, volume }: Music, input: number, total: number): string[] {
  const delay = Math.round(Math.max(0, start) * 1000)
  const fade = Math.min(FADE, total / 2)
  const song = [
    EVEN_SOUND,
    `volume=${volume}`,
    // It would crack if it began in the middle of a sound.
    'afade=t=in:d=0.02',
    `adelay=delays=${delay}:all=1`,
    `afade=t=out:st=${seconds(total - fade)}:d=${seconds(fade)}`,
  ]
  return [
    `[${input}:a:0]${song.join(',')}[song]`,
    // The limiter only does something where the two together would be too loud.
    '[parts][song]amix=duration=first:normalize=0,alimiter=limit=0.95:level=0:latency=1[sound]',
  ]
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
