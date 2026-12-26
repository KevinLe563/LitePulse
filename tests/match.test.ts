import { describe, expect, it } from 'vitest'
import { cutToAction, matchToMusic, type Scene } from '../src/shared/match.ts'
import { type MontagePart, PACES } from '../src/shared/montage.ts'

/** A clip that is used from the start to the end. */
function scene(videoId: string, duration: number, ...kills: number[]): Scene {
  return {
    part: { videoId, start: 0, end: duration },
    duration,
    events: kills.map((time) => ({ kind: 'kill', time })),
  }
}

const scenes = [
  scene('ace', 20, 4, 6, 8, 9, 12.3),
  scene('double', 15, 5.2, 7.1),
  scene('single', 12, 6),
  scene('triple', 18, 5, 8, 9.4),
]
/** 120 beats per minute, from 0.25 seconds on. */
const beats = Array.from({ length: 300 }, (_, i) => 0.25 + i / 2)
const drop = 30.25

/** When the last kill of each clip happens, and when each clip ends, in seconds of the song. */
function timesOf(parts: MontagePart[], songStart: number, from = scenes) {
  let time = -songStart
  return parts.map(({ videoId, start, end }) => {
    const { events } = from.find(({ part }) => part.videoId === videoId) ?? { events: [] }
    const kill = time + (events.at(-1)?.time ?? 0) - start
    time += end - start
    return { videoId, kill, end: time }
  })
}
const isOnBeat = (time: number) => beats.some((beat) => Math.abs(beat - time) < 0.001)

describe('clips that are matched to music', () => {
  it.each(PACES)('are cut on beats, and so are their last kills (%s)', (pace) => {
    const { parts, songStart } = matchToMusic(scenes, pace, { beats, drop })
    const times = timesOf(parts, songStart)
    for (const { kill, end } of times) expect([kill, end].map(isOnBeat)).toEqual([true, true])
    expect(times.find(({ videoId }) => videoId === 'ace')?.kill).toBeCloseTo(drop)
    // There is something before the drop, and something after it.
    expect(times.map(({ videoId }) => videoId)).toEqual(['double', 'single', 'ace', 'triple'])
    // All kills stay, and everything is there in the clips.
    for (const { videoId, start, end } of parts) {
      const { events, duration } = scenes.find(({ part }) => part.videoId === videoId) ?? scenes[0]
      expect(start).toBeGreaterThanOrEqual(0)
      expect(start).toBeLessThan(events[0].time)
      expect(end).toBeGreaterThan(events.at(-1)?.time ?? 0)
      expect(end).toBeLessThanOrEqual(duration)
    }
  })

  it('get shorter with a faster pace, and can get longer again', () => {
    const lengths = PACES.map((pace) => {
      const { parts } = matchToMusic(scenes, pace, { beats, drop })
      return parts.reduce((sum, { start, end }) => sum + end - start, 0)
    })
    expect(lengths[0]).toBeGreaterThan(lengths[1])
    expect(lengths[1]).toBeGreaterThan(lengths[2])

    const matchAgain = (from: MontagePart[]) => {
      const again = from.map((part) => {
        const known = scenes.find((scene) => scene.part.videoId === part.videoId) ?? scenes[0]
        return { ...known, part }
      })
      return matchToMusic(again, 'relaxed', { beats, drop }).parts
    }
    const relaxed = matchToMusic(scenes, 'relaxed', { beats, drop }).parts
    const fast = matchToMusic(scenes, 'fast', { beats, drop }).parts
    for (const [i, { videoId, start, end }] of matchAgain(fast).entries()) {
      expect(videoId).toBe(relaxed[i].videoId)
      expect([start, end]).toEqual([
        expect.closeTo(relaxed[i].start),
        expect.closeTo(relaxed[i].end),
      ])
    }
  })

  it('keep the order and the song as the player wants them', () => {
    const arranged = matchToMusic(scenes, 'normal', { beats, drop }, { isArranged: true })
    expect(arranged.parts.map(({ videoId }) => videoId)).toEqual(
      scenes.map(({ part }) => part.videoId),
    )
    expect(timesOf(arranged.parts, arranged.songStart)[0].kill).toBeCloseTo(drop)

    // The song only begins after 1.7 seconds, and nothing before it can be on a beat.
    const placed = matchToMusic(scenes, 'normal', { beats, drop }, { songStart: 1.7 })
    expect(placed.songStart).toBe(1.7)
    for (const { kill } of timesOf(placed.parts, 1.7)) expect(isOnBeat(kill)).toBe(true)
  })

  it('begin with the first beat if there is no drop, or not enough before it', () => {
    for (const early of [undefined, 1.25]) {
      const { parts, songStart } = matchToMusic(scenes, 'normal', { beats, drop: early })
      expect(songStart).toBe(-0.25)
      expect(parts.map(({ videoId }) => videoId)).toEqual(scenes.map(({ part }) => part.videoId))
      for (const { kill } of timesOf(parts, songStart)) expect(isOnBeat(kill)).toBe(true)
    }
  })

  it('can be short, have no kills, or outlast the song', () => {
    const odd = [
      scene('start', 5, 0),
      scene('end', 5, 5),
      scene('blink', 0.4, 0.2),
      scene('none', 7.3),
      scene('long', 200, 2, 190),
      scene('late', 9, 4),
    ]
    const { parts } = matchToMusic(odd, 'relaxed', { beats, drop })
    expect(parts).toHaveLength(odd.length)
    for (const { videoId, start, end } of parts) {
      const duration = odd.find(({ part }) => part.videoId === videoId)?.duration ?? 0
      expect(start).toBeGreaterThanOrEqual(0)
      expect(end - start).toBeGreaterThan(0.19)
      expect(end).toBeLessThanOrEqual(duration)
    }
  })

  it('leave out the kills that the player has cut out', () => {
    const cut = { ...scene('a', 30, 5, 10, 20), part: { videoId: 'a', start: 8, end: 15 } }
    const { parts } = matchToMusic([cut], 'relaxed', { beats })
    expect(parts[0].start).toBeGreaterThan(5)
    expect(parts[0].end).toBeLessThan(20)
    expect(cutToAction([cut], 'relaxed')).toEqual([{ videoId: 'a', start: 8.2, end: 11.8 }])
  })
})
