import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeSafely } from '../files.ts'
import type { Ffmpeg, VideoInfo } from './ffmpeg.ts'

/** How a video becomes small enough. Bitrates are in kilobits per second. */
export interface ShrinkPlan {
  height: number
  /** Only set if the video has more frames per second than it should. */
  fps?: number
  video: number
  audio: number
}

/** The fewest kilobits per second that each height still looks fine with, at 60 fps. */
const HEIGHTS = [
  { height: 2160, needs: 12_000 },
  { height: 1440, needs: 6000 },
  { height: 1080, needs: 3500 },
  { height: 720, needs: 1000 },
  { height: 480, needs: 400 },
]
const MAX_FPS = 60
/** With half as many frames, a video needs a bit more than half. */
const NEEDS_AT_30 = 0.6
const AUDIO = 128
/** For videos that have less than this for everything, the sound gets less too. */
const TIGHT = 1000
const TIGHT_AUDIO = 96
/** What is left for the index of the file, and for encoders that miss their goal a little. */
const SPARE = 0.97
const ATTEMPTS = 3
/** How much of the time the first pass takes. */
const FIRST_PASS = 0.5

/** Decides how to fit a video into so many bytes. Returns nothing if it is too long for that. */
export function planShrink(video: VideoInfo, bytes: number): ShrinkPlan | undefined {
  const total = Math.floor((bytes * 8 * SPARE) / 1000 / video.duration)
  const audio = video.hasAudio ? (total < TIGHT ? TIGHT_AUDIO : AUDIO) : 0
  const kilobits = total - audio
  const needed = video.fps > 31 ? 1 : NEEDS_AT_30
  const best = HEIGHTS.find(({ needs }) => kilobits >= needs * needed)
  return (
    best && {
      height: Math.min(best.height, video.height),
      ...(video.fps > MAX_FPS + 1 && { fps: MAX_FPS }),
      video: kilobits,
      audio,
    }
  )
}

interface ShrinkOptions {
  source: string
  target: string
  bytes: number
  plan: ShrinkPlan
  /** Seconds. */
  duration: number
  /** From 0 to 1. */
  onProgress: (progress: number) => void
  signal: AbortSignal
}

/** Makes a copy of a video that has at most so many bytes, and plays everywhere. */
export async function shrink(ffmpeg: Ffmpeg, options: ShrinkOptions): Promise<void> {
  const { source, target, bytes, plan, duration, onProgress, signal } = options
  await writeSafely(target, async (file) => {
    let bitrate = plan.video
    for (let attempt = 1; ; attempt++) {
      await encode(bitrate, file)
      const { size } = await stat(file)
      if (size <= bytes) return
      if (attempt === ATTEMPTS) throw new Error(`Still ${size} bytes instead of ${bytes}`)
      bitrate = Math.floor(bitrate * (bytes / size) * SPARE)
    }
  })

  /** Looks at the whole video first, so that every scene gets what it needs. */
  async function encode(bitrate: number, file: string): Promise<void> {
    const folder = await mkdtemp(join(tmpdir(), 'litepulse-'))
    const run = (pass: 1 | 2, output: string[]) =>
      ffmpeg.run(
        [
          ...['-i', source, '-map', '0:v:0', '-vf', filters(plan)],
          ...['-fps_mode', 'vfr', '-enc_time_base:v', '1/90000'],
          ...['-c:v', 'libx264', '-preset', 'veryfast', '-b:v', `${bitrate}k`],
          ...['-maxrate', `${bitrate * 2}k`, '-bufsize', `${bitrate * 4}k`],
          ...['-pass', `${pass}`, '-passlogfile', join(folder, 'pass'), ...output],
        ],
        {
          isPatient: true,
          onProgress: (seconds) => {
            const done = Math.min(1, seconds / duration)
            onProgress(pass === 1 ? done * FIRST_PASS : FIRST_PASS + done * (1 - FIRST_PASS))
          },
          signal,
        },
      )
    try {
      await run(1, ['-f', 'null', '-'])
      await run(2, [
        ...(plan.audio ? ['-map', '0:a:0', '-c:a', 'aac', '-b:a', `${plan.audio}k`] : []),
        ...['-movflags', '+faststart', file],
      ])
    } finally {
      // FFmpeg may still be closing its files when it has been stopped.
      await rm(folder, { recursive: true, force: true, maxRetries: 5 })
    }
  }
}

function filters({ height, fps }: ShrinkPlan): string {
  // Only drops frames. Moving them would take them away from their sound.
  const isDue = fps && `isnan(prev_selected_t)+gte(t-prev_selected_t,${(0.75 / fps).toFixed(6)})`
  return `${isDue ? `select='${isDue}',` : ''}scale=-2:${height}:flags=bicubic,format=yuv420p`
}
