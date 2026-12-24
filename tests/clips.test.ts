import { describe, expect, it } from 'vitest'
import { LivePlanner, planClips } from '../src/shared/clips.ts'
import { describeEvents, eventsBetween, type GameEvent } from '../src/shared/events.ts'
import { type AutoClipRules, DEFAULT_GAME_SETTINGS } from '../src/shared/settings.ts'

const defaults = DEFAULT_GAME_SETTINGS.valorant.autoClip
const rules = (changes: Partial<AutoClipRules>): AutoClipRules => ({ ...defaults, ...changes })
const kill = (time: number, headshot = false): GameEvent => ({ kind: 'kill', time, headshot })
const death = (time: number): GameEvent => ({ kind: 'death', time })
const assist = (time: number): GameEvent => ({ kind: 'assist', time })
const win = (start: number, time: number): GameEvent => ({ kind: 'win', start, time })
const victory = (start: number, time: number): GameEvent => ({ kind: 'victory', start, time })
const task = (time: number, end: number, name?: string): GameEvent => ({
  ...{ kind: 'task', time, end },
  ...(name && { name }),
})
const spans = (events: GameEvent[], changes: Partial<AutoClipRules>) =>
  planClips(events, rules(changes)).map(({ start, end }) => [start, end])

describe('planClips', () => {
  it('clips a kill with some time before and after', () => {
    const changes = { minKills: 1, secondsBefore: 8, secondsAfter: 5 }
    expect(spans([kill(60)], changes)).toEqual([[52, 65]])
    expect(spans([kill(3)], changes)).toEqual([[0, 8]])
  })

  it('only clips streaks that are long enough', () => {
    const events = [kill(20), kill(100), kill(108), kill(200), kill(210), kill(221)]
    const changes = { minKills: 2, streakGap: 12, secondsBefore: 5, secondsAfter: 5 }
    expect(spans(events, changes)).toEqual([
      [95, 113],
      [195, 226],
    ])
    expect(spans(events, { ...changes, minKills: 3 })).toEqual([[195, 226]])
  })

  it('can leave out kills that were not headshots', () => {
    const events = [kill(20), kill(100, true)]
    expect(spans(events, { minKills: 1, headshotsOnly: true })).toEqual([[92, 105]])
  })

  it('adds deaths and assists when asked to', () => {
    const events = [assist(30), death(100)]
    expect(spans(events, {})).toEqual([])
    expect(spans(events, { deaths: true })).toEqual([[92, 105]])
    expect(spans(events, { deaths: true, assists: true })).toEqual([
      [22, 35],
      [92, 105],
    ])
  })

  it('clips the end of a match from the start of its last fight, and rounds when asked to', () => {
    const events = [win(100, 125), victory(180, 210)]
    const changes = { secondsBefore: 8, secondsAfter: 5 }
    expect(spans(events, changes)).toEqual([[172, 215]])
    expect(spans(events, { ...changes, matchEnds: false })).toEqual([])
    expect(spans(events, { ...changes, roundsWon: true })).toEqual([
      [92, 130],
      [172, 215],
    ])
  })

  it('clips every task on its own when asked to', () => {
    const events = [task(20, 80), task(81, 96), task(97, 112)]
    const { autoClip } = DEFAULT_GAME_SETTINGS.aimlabs
    expect(spans(events, autoClip)).toEqual([])
    expect(spans(events, { ...autoClip, enabled: true })).toEqual([
      [17, 85],
      [78, 101],
      [94, 117],
    ])
  })

  it('joins moments that overlap, up to the longest clip allowed', () => {
    const events = [kill(20), death(28), kill(36)]
    const changes = { minKills: 1, deaths: true, streakGap: 3, secondsBefore: 5, secondsAfter: 5 }
    const [clip, ...rest] = planClips(events, rules(changes))
    expect(rest).toEqual([])
    expect(clip).toEqual({ start: 15, end: 41, events })
    expect(spans(events, { ...changes, maxLength: 20 })).toEqual([
      [15, 33],
      [31, 41],
    ])
  })

  it('makes nothing when auto-clipping is off', () => {
    expect(spans([kill(20), kill(22)], { enabled: false })).toEqual([])
  })
})

describe('LivePlanner', () => {
  it('waits until a streak can no longer grow', () => {
    const planner = new LivePlanner()
    const twoKills = rules({ minKills: 2, streakGap: 15, secondsBefore: 8, secondsAfter: 5 })
    planner.add([kill(100)])
    planner.add([kill(110)])
    expect(planner.take(118, twoKills)).toEqual([])
    planner.add([kill(120)])
    expect(planner.take(130, twoKills)).toEqual([])
    expect(planner.take(136, twoKills)).toMatchObject([{ start: 92, end: 125 }])
    expect(planner.take(500, twoKills)).toEqual([])
  })

  it('waits for the end of a task, which is only known by then', () => {
    const planner = new LivePlanner()
    expect(planner.take(100, defaults)).toEqual([])
    planner.add([task(40, 100)])
    expect(planner.take(104, defaults)).toEqual([])
    expect(planner.take(116, defaults)).toMatchObject([{ start: 32, end: 105 }])
  })

  it('does not go back to old events when the rules change', () => {
    const planner = new LivePlanner()
    planner.add([death(50)])
    expect(planner.take(100, rules({}))).toEqual([])
    planner.add([death(140)])
    expect(planner.take(200, rules({ deaths: true }))).toMatchObject([{ events: [death(140)] }])
  })

  it('makes the same clips as planning at the end', () => {
    const events = [kill(10), death(14), kill(40), kill(52), kill(63), death(70), kill(200)]
    for (const changes of [{ minKills: 1 }, { minKills: 1, deaths: true }, { deaths: true }]) {
      const planner = new LivePlanner()
      const live = []
      for (let time = 0; time < 300; time++) {
        planner.add(events.filter((event) => event.time === time))
        live.push(...planner.take(time, rules(changes)))
      }
      expect(live).toEqual(planClips(events, rules(changes)))
    }
  })
})

describe('events', () => {
  it('names a clip after what happens in it', () => {
    expect(describeEvents([kill(1)])).toBe('Kill')
    expect(describeEvents([kill(1, true)])).toBe('Headshot kill')
    expect(describeEvents([kill(1), death(2), kill(3)])).toBe('Double kill')
    expect(describeEvents(Array.from({ length: 6 }, (_, i) => kill(i)))).toBe('6 kills')
    expect(describeEvents([assist(1), death(2)])).toBe('Death')
    expect(describeEvents([win(1, 9), victory(20, 30)])).toBe('Victory')
    expect(describeEvents([task(10, 70)])).toBe('Task')
    expect(describeEvents([task(0, 4, 'Gridshot'), task(9, 69, 'Sixshot')])).toBe('Sixshot')
    expect(describeEvents([])).toBe('Clip')
    // Every game has its own words for this.
    const five = Array.from({ length: 5 }, (_, i) => kill(i))
    expect(describeEvents(five, 'valorant')).toBe('5 kills')
    expect(describeEvents(five, 'league')).toBe('Pentakill')
  })

  it('counts event times from the start of a clip', () => {
    expect(eventsBetween([kill(5), kill(20), death(31)], 18, 30)).toEqual([kill(2)])
    // A clip may begin in the middle of a fight.
    expect(eventsBetween([win(10, 40), win(60, 80)], 20, 90)).toEqual([win(0, 20), win(40, 60)])
    // Or in the middle of a task.
    const tasks = [task(0, 9), task(10, 70), task(72, 132), task(133, 193)]
    expect(eventsBetween(tasks, 30, 50)).toEqual([task(0, 20)])
    expect(eventsBetween(tasks, 40, 110)).toEqual([task(0, 30), task(32, 70)])
    // A clip of one task shows a bit of the ones before and after it.
    expect(eventsBetween(tasks, 69, 137)).toEqual([task(3, 63)])
    // When several parts are joined, the second one begins later in the new video.
    expect(eventsBetween([win(62, 80), task(90, 95)], 60, 100, 30)).toEqual([
      win(32, 50),
      task(60, 65),
    ])
  })
})
