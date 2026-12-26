import type { GameEvent } from '../../shared/events.ts'
import type { GameId } from '../../shared/games.ts'
import type { Video } from '../../shared/library.ts'
import { lookFilters, lookSize } from '../ffmpeg/capture.ts'
import type { Ffmpeg, VideoInfo } from '../ffmpeg/ffmpeg.ts'
import type { GamePack } from '../games/detector.ts'
import type { Library } from './library.ts'

interface Tools {
  ffmpeg: Ffmpeg
  library: Library
  loadPack: (game: GameId) => Promise<GamePack>
}

/** How many pictures per second it looks at now. */
const RATE = 60
/** How much of the video around a kill it looks at, before and after it each. In seconds. */
const AROUND = 0.6
/** During a match, the app looks five times per second, so no kill is off by more than this. */
const MAX_ERROR = 0.25
/** Times that are closer together than this are from the same kill. */
const SAME = 0.04

/**
 * Finds out exactly when the kills in a clip can be seen, and remembers that. Returns everything
 * that happens in the clip. During a match, the app only looks a few times per second.
 */
export async function timeKills(id: string, tools: Tools): Promise<GameEvent[]> {
  const { ffmpeg, library, loadPack } = tools
  const video = library.get(id)
  if (!video) return []
  const hasKills = video.events.some(({ kind }) => kind === 'kill')
  if (video.isExact || !video.game || !hasKills) return video.events
  const pack = await loadPack(video.game)
  if (!pack.isVisual) return video.events

  const source = library.pathOf(video)
  const info = await ffmpeg.probe(source)
  const kills = video.events.filter(({ kind }) => kind === 'kill').map(({ time }) => time)
  const seen: number[] = []
  for (const kill of kills) {
    for (const time of await findKills(kill, source, info, pack, ffmpeg)) {
      // Kills in quick succession are seen more than once.
      if (seen.every((other) => Math.abs(other - time) > SAME)) seen.push(time)
    }
  }
  const exact = pairUp(
    kills.toSorted((a, b) => a - b),
    seen.toSorted((a, b) => a - b),
  )
  const events = video.events.map((event) => {
    return event.kind === 'kill' ? { ...event, time: exact.get(event.time) ?? event.time } : event
  })
  await library.update(id, { events, isExact: true } satisfies Partial<Video>)
  return events
}

/** Looks at the video around a kill. Returns when kills can be seen there. */
async function findKills(
  kill: number,
  source: string,
  info: VideoInfo,
  pack: GamePack,
  ffmpeg: Ffmpeg,
): Promise<number[]> {
  const start = Math.max(0, kill - AROUND)
  const { width, height } = lookSize(info, pack.view)
  const image = Buffer.alloc(width * height * 3)
  const detector = pack.createDetector()
  const found: GameEvent[] = []
  let [filled, looks] = [0, 0]
  const filters = [`fps=${RATE}:start_time=0`, ...lookFilters(info, pack.view), 'format=rgb24']
  await ffmpeg.run(
    [
      ...['-ss', start.toFixed(6), '-t', `${2 * AROUND}`, '-i', source],
      ...['-an', '-vf', filters.join(','), '-f', 'rawvideo', 'pipe:1'],
    ],
    {
      isPatient: true,
      onOutput: (data) => {
        for (let read = 0; read < data.length; ) {
          const copied = data.copy(image, filled, read)
          read += copied
          filled += copied
          if (filled < image.length) continue
          const time = start + looks++ / RATE
          found.push(...detector.look({ width, height, data: image }, time, time))
          filled = 0
        }
      },
    },
  )
  found.push(...detector.flush())
  return found
    .filter(({ kind, time }) => kind === 'kill' && Math.abs(time - kill) <= MAX_ERROR)
    .map(({ time }) => time)
}

/**
 * Tells which kill is which. There can be two within a fraction of a second, so it's not enough
 * to look for the closest one. They keep their order, and as few as possible are left over.
 */
function pairUp(kills: number[], seen: number[]): Map<number, number> {
  interface Pairs {
    cost: number
    pairs: Array<[number, number]>
  }
  /** The best pairs for the kills so far, for every number of times that they could be from. */
  let best: Pairs[] = Array.from({ length: seen.length + 1 }, () => ({ cost: 0, pairs: [] }))
  for (const kill of kills) {
    const next: Pairs[] = []
    for (let i = 0; i <= seen.length; i++) {
      const options = [{ cost: best[i].cost + 1, pairs: best[i].pairs }]
      if (i > 0) {
        const time = seen[i - 1]
        const distance = Math.abs(time - kill)
        const { cost, pairs } = best[i - 1]
        options.push(next[i - 1])
        if (distance <= MAX_ERROR) {
          options.push({ cost: cost + distance, pairs: [...pairs, [kill, time]] })
        }
      }
      next.push(options.reduce((a, b) => (b.cost < a.cost ? b : a)))
    }
    best = next
  }
  return new Map(best[seen.length].pairs)
}
