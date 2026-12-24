import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import type { Ffmpeg } from '../../src/main/ffmpeg/ffmpeg.ts'
import { ffmpegPath } from '../../src/main/ffmpeg/path.ts'
import type { RgbImage, View } from '../../src/main/games/detector.ts'
import tarkov from '../../src/main/games/tarkov/index.ts'
import tft from '../../src/main/games/tft/index.ts'
import valorant from '../../src/main/games/valorant/index.ts'
import { drawFeed, type FeedRow } from './feed.ts'
import { drawPlayerList, type ListScene } from './playerList.ts'
import { drawRaid, type RaidPage } from './raid.ts'

export const FFMPEG = ffmpegPath()

/** Tests that need the real FFmpeg are skipped where it is not installed. */
export const hasFfmpeg = /hybrid_fragmented/.test(
  spawnSync(FFMPEG, ['-hide_banner', '-h', 'muxer=mp4'], { encoding: 'utf8' }).stdout ?? '',
)

/** A row that enters the kill feed at a certain second and stays for five seconds. */
export type MatchRow = FeedRow & { at: number }

/** Makes a video that looks like a match to LitePulse: a moving picture with a kill feed. */
export function makeMatch(
  file: string,
  seconds: number,
  rows: MatchRow[],
  height = 720,
): Promise<void> {
  const draw = (time: number) =>
    drawFeed({ rows: rows.filter((row) => time >= row.at && time < row.at + 5) })
  return makeVideo(file, seconds, height, valorant.view, draw)
}

/** What a match of Teamfight Tactics shows from a certain second on. The first is from 0. */
export type RoundScene = ListScene & { from: number }

/** The same for Teamfight Tactics, with the list of players and the rounds. */
export function makeRounds(file: string, seconds: number, scenes: RoundScene[]): Promise<void> {
  const pictures = scenes.map(drawPlayerList)
  const draw = (time: number) => pictures[scenes.findLastIndex((scene) => time >= scene.from)]
  return makeVideo(file, seconds, 720, tft.view, draw)
}

/** The same for a raid in Escape from Tarkov. */
export function makeRaid(
  file: string,
  seconds: number,
  scenes: Array<RaidPage & { from: number }>,
): Promise<void> {
  const draw = (time: number) => {
    const scene = scenes.findLast(({ from }) => time >= from) ?? scenes[0]
    return drawRaid(scene, time)
  }
  return makeVideo(file, seconds, 720, tarkov.view, draw)
}

/** How many pictures of the part that a detector looks at there are in a second. */
const DRAWN_RATE = 10

async function makeVideo(
  file: string,
  seconds: number,
  height: number,
  view: View,
  draw: (time: number) => RgbImage,
): Promise<void> {
  const width = (height * 16) / 9
  const scale = height / 1080
  const pictures = Array.from({ length: seconds * DRAWN_RATE }, (_, i) => i / DRAWN_RATE)
  const { width: drawnWidth, height: drawnHeight } = draw(0)
  const background = `testsrc2=size=${width}x${height}:rate=30:duration=${seconds}`
  const size = `scale=${drawnWidth * scale}:${drawnHeight * scale}`
  const place = [width / 2 + view.left * height, view.top * height].map(Math.round).join(':')
  const ffmpeg = spawn(
    FFMPEG,
    [
      ...['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pixel_format', 'rgb24'],
      ...['-video_size', `${drawnWidth}x${drawnHeight}`],
      ...['-framerate', `${DRAWN_RATE}`, '-i', 'pipe:0'],
      '-filter_complex',
      `${background},eq=brightness=-0.3:saturation=0.4[game];[0:v]${size}[drawn];[game][drawn]overlay=${place}:shortest=1,format=yuv420p`,
      ...['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '20', file],
    ],
    { stdio: ['pipe', 'ignore', 'inherit'] },
  )
  for (const time of pictures) {
    if (!ffmpeg.stdin.write(draw(time).data)) await once(ffmpeg.stdin, 'drain')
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
