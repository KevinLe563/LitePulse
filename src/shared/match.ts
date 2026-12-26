import type { GameEvent } from './events.ts'
import type { MontagePart, Pace, Song } from './montage.ts'

/** A part of a montage, together with what is known about its clip. */
export interface Scene {
  part: MontagePart
  /** How long the whole clip is. */
  duration: number
  /** Everything that happens in the whole clip. */
  events: GameEvent[]
}

export interface Matched {
  parts: MontagePart[]
  /** When the song begins, in seconds of the montage. */
  songStart: number
}

/** How many seconds there are at least before the first kill of a clip, and after the last one. */
const ROOM: Record<Pace, number> = { relaxed: 1.8, normal: 0.9, fast: 0.45 }
/** Kills that the player has cut out stay out, by at least this many seconds. */
const APART = 0.3

/** What has to be seen of a clip, and what can be. In seconds of the clip. */
interface Action {
  videoId: string
  kills: number
  first: number
  last: number
  from: number
  to: number
}

/** Cuts out the waiting before the first and after the last kill of each clip. */
export function cutToAction(scenes: Scene[], pace: Pace): MontagePart[] {
  const room = ROOM[pace]
  return scenes.map((scene) => {
    const { videoId, kills, first, last, from, to } = actionOf(scene)
    if (kills === 0) return scene.part
    return { videoId, start: Math.max(from, first - room), end: Math.min(to, last + room) }
  })
}

/**
 * Cuts the clips so that the last kill of each one is on a beat, and the next clip begins on
 * one. The best clip gets the drop of the song, if it has one and the player doesn't mind.
 */
export function matchToMusic(
  scenes: Scene[],
  pace: Pace,
  song: Pick<Song, 'beats' | 'drop'>,
  chosen: { isArranged?: boolean; songStart?: number } = {},
): Matched {
  const actions = scenes.map(actionOf)
  if (chosen.songStart !== undefined) {
    const parts = layOut(actions, -chosen.songStart, song.beats, pace)
    return { parts, songStart: chosen.songStart }
  }
  return (
    matchToDrop(actions, pace, song, chosen.isArranged) ?? {
      parts: layOut(actions, song.beats[0], song.beats, pace),
      songStart: -song.beats[0],
    }
  )
}

function actionOf({ part, duration, events }: Scene): Action {
  const { videoId, start, end } = part
  const kills = events.filter(({ kind }) => kind === 'kill').map(({ time }) => time)
  const seen = kills.filter((time) => time >= start && time <= end)
  if (seen.length === 0) return { videoId, kills: 0, first: start, last: end, from: start, to: end }
  const before = kills.filter((time) => time < start).map((time) => time + APART)
  const after = kills.filter((time) => time > end).map((time) => time - APART)
  const [first, last] = [Math.min(...seen), Math.max(...seen)]
  return {
    ...{ videoId, kills: seen.length, first, last },
    // What the player sees now can always stay.
    from: Math.min(start, Math.max(0, ...before)),
    to: Math.max(end, Math.min(duration, ...after)),
  }
}

/** Works from the drop to both sides. Returns nothing if there isn't enough of the song before. */
function matchToDrop(
  actions: Action[],
  pace: Pace,
  { beats, drop }: Pick<Song, 'beats' | 'drop'>,
  isArranged = false,
): Matched | undefined {
  const best = actions.reduce((a, b) => (b.kills > a.kills ? b : a))
  if (drop === undefined || best.kills === 0) return undefined
  const place = actions.indexOf(best)
  const others = actions.toSpliced(place, 1)

  const finale = startBefore(best, drop, beats, pace)
  // There should be something left for after the drop.
  const most = isArranged ? place : Math.ceil(others.length / 2)
  for (let amount = most; amount >= (isArranged ? place : 0); amount--) {
    let start = drop - (best.last - finale)
    const parts: MontagePart[] = []
    for (const action of others.slice(0, amount).reverse()) {
      const part = partBefore(action, start, beats, pace)
      parts.unshift(part)
      start -= part.end - part.start
    }
    if (start < 0) continue
    const end = endAfter(best, drop, beats, pace)
    parts.push({ videoId: best.videoId, start: finale, end })
    const next = drop + end - best.last
    return {
      parts: [...parts, ...layOut(others.slice(amount), next, beats, pace)],
      songStart: -start,
    }
  }
  return undefined
}

/** Puts clips behind each other, from some time of the song on. */
function layOut(actions: Action[], from: number, beats: number[], pace: Pace): MontagePart[] {
  let time = from
  return actions.map((action) => {
    const part = partAfter(action, time, beats, pace)
    time += part.end - part.start
    return part
  })
}

/** The part of a clip that begins at some time of the song. */
function partAfter(action: Action, time: number, beats: number[], pace: Pace): MontagePart {
  const { videoId, kills, first, last, from, to } = action
  if (kills === 0) {
    const end = beats.findLast((beat) => beat <= time + to - from) ?? time
    return { videoId, start: from, end: end - time > (to - from) / 2 ? from + end - time : to }
  }
  const [least, most] = [time + last - first, time + last - from]
  const kill =
    beats.find((beat) => beat >= least + ROOM[pace] && beat <= most) ??
    beats.findLast((beat) => beat >= least && beat <= most) ??
    Math.min(least + ROOM[pace], most)
  return {
    videoId,
    start: Math.max(from, last - (kill - time)),
    end: endAfter(action, kill, beats, pace),
  }
}

/** The part of a clip that ends at some time of the song. */
function partBefore(action: Action, time: number, beats: number[], pace: Pace): MontagePart {
  const { videoId, kills, last, from, to } = action
  if (kills === 0) {
    const start = beats.find((beat) => beat >= time - (to - from)) ?? time
    return { videoId, start: from, end: time - start > (to - from) / 2 ? from + time - start : to }
  }
  const [least, most] = [time - (to - last), time]
  const kill =
    beats.findLast((beat) => beat <= most - ROOM[pace] && beat >= least) ??
    beats.find((beat) => beat <= most && beat >= least) ??
    Math.max(most - ROOM[pace], least)
  return {
    videoId,
    start: startBefore(action, kill, beats, pace),
    end: Math.min(to, last + time - kill),
  }
}

/** Where a clip has to start for its last kill to be at `kill`, and its first picture on a beat. */
function startBefore(action: Action, kill: number, beats: number[], pace: Pace): number {
  const { first, last, from } = action
  const [least, most] = [kill - (last - from), kill - (last - first)]
  const start =
    beats.findLast((beat) => beat <= most - ROOM[pace] && beat >= least) ??
    beats.find((beat) => beat <= most && beat >= least) ??
    Math.max(most - ROOM[pace], least)
  return Math.max(from, last - (kill - start))
}

/** The same for its end. */
function endAfter({ last, to }: Action, kill: number, beats: number[], pace: Pace): number {
  const most = kill + to - last
  const end =
    beats.find((beat) => beat >= kill + ROOM[pace] && beat <= most) ??
    beats.findLast((beat) => beat > kill + 0.1 && beat <= most) ??
    Math.min(kill + ROOM[pace], most)
  return Math.min(to, last + end - kill)
}
