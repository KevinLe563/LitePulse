import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import type { Ffmpeg } from '../../src/main/ffmpeg/ffmpeg.ts'
import { ffmpegPath } from '../../src/main/ffmpeg/path.ts'
import { drawFeed, FEED_HEIGHT, FEED_WIDTH, type FeedRow } from './feed.ts'

export const FFMPEG = ffmpegPath()

/** Tests that need the real FFmpeg are skipped where it is not installed. */
export const hasFfmpeg = /hybrid_fragmented/.test(
  spawnSync(FFMPEG, ['-hide_banner', '-h', 'muxer=mp4'], { encoding: 'utf8' }).stdout ?? '',
)

/** A row that enters the kill feed at a certain second and stays for five seconds. */
export type MatchRow = FeedRow & { at: number }

const FEED_RATE = 10

/** Makes a video that looks like a match to LitePulse: a moving picture with a kill feed. */
export async function makeMatch(
  file: string,
  seconds: number,
  rows: MatchRow[],
  height = 720,
): Promise<void> {
  const width = (height * 16) / 9
  const scale = height / 1080
  const picture = `testsrc2=size=${width}x${height}:rate=30:duration=${seconds}`
  const feed = `scale=${FEED_WIDTH * scale}:${FEED_HEIGHT * scale}`
  const place = `overlay=${width / 2}:${Math.round(59 * scale)}:shortest=1`
  const ffmpeg = spawn(
    FFMPEG,
    [
      ...['-hide_banner', '-loglevel', 'error', '-y'],
      ...[
        '-f',
        'rawvideo',
        '-pixel_format',
        'rgb24',
        '-video_size',
        `${FEED_WIDTH}x${FEED_HEIGHT}`,
      ],
      ...['-framerate', `${FEED_RATE}`, '-i', 'pipe:0'],
      '-filter_complex',
      `${picture},eq=brightness=-0.3:saturation=0.4[game];[0:v]${feed}[feed];[game][feed]${place},format=yuv420p`,
      ...['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '20', file],
    ],
    { stdio: ['pipe', 'ignore', 'inherit'] },
  )
  let lastRows = ''
  let image = drawFeed({ rows: [] }).data
  for (let frame = 0; frame < seconds * FEED_RATE; frame++) {
    const time = frame / FEED_RATE
    const visible = rows.filter((row) => time >= row.at && time < row.at + 5)
    if (JSON.stringify(visible) !== lastRows) {
      lastRows = JSON.stringify(visible)
      image = drawFeed({ rows: visible }).data
    }
    if (!ffmpeg.stdin.write(image)) await once(ffmpeg.stdin, 'drain')
  }
  ffmpeg.stdin.end()
  const [code] = await once(ffmpeg, 'close')
  if (code !== 0) throw new Error('Making the match video failed.')
}

/**
 * Finds the longest time between two frames in each part of a video, and returns the middle
 * one of them. So it doesn't matter that a busy computer loses some frames now and then.
 *
 * @param length How long each part is, in seconds.
 */
export async function usualGap(ffmpeg: Ffmpeg, file: string, length: number): Promise<number> {
  const log = await ffmpeg.run(['-i', file, '-vf', 'showinfo=checksum=0', '-f', 'null', '-'])
  const times = [...log.matchAll(/pts_time:([\d.]+)/g)].map(([, time]) => Number(time))
  const gaps: number[] = []
  for (let i = 1; i < times.length; i++) {
    const part = Math.floor(times[i - 1] / length)
    gaps[part] = Math.max(gaps[part] ?? 0, times[i] - times[i - 1])
  }
  return gaps.sort((a, b) => a - b)[Math.floor((gaps.length - 1) / 2)]
}
