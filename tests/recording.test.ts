import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { now } from '../src/main/clock.ts'
import type { CaptureSource } from '../src/main/ffmpeg/capture.ts'
import { copyPart, joinParts } from '../src/main/ffmpeg/edit.ts'
import { SOFTWARE_ENCODER } from '../src/main/ffmpeg/encoders.ts'
import { Ffmpeg } from '../src/main/ffmpeg/ffmpeg.ts'
import tarkov from '../src/main/games/tarkov/index.ts'
import tft from '../src/main/games/tft/index.ts'
import valorant from '../src/main/games/valorant/index.ts'
import { Library } from '../src/main/library/library.ts'
import { LiveRecording, type RecordingTools } from '../src/main/recording/liveRecording.ts'
import type { SoundSource } from '../src/main/recording/recorder.ts'
import type { GameEvent } from '../src/shared/events.ts'
import type { Video } from '../src/shared/library.ts'
import { DEFAULT_GAME_SETTINGS, type GameSettings } from '../src/shared/settings.ts'
import { FFMPEG, hasFfmpeg, makeMatch, makeRaid, makeRounds } from './support/ffmpeg.ts'
import { findSignals, playSignals } from './support/signals.ts'

/** A quiet hum, delivered the way the sound capture does it. */
const hum: SoundSource = (onSound) => {
  const pcm = Int16Array.from({ length: 1920 }, (_, i) => 3000 * Math.sin(i / 20))
  const timer = setInterval(() => onSound('speakers', pcm, now() - 0.02), 20)
  return () => clearInterval(timer)
}

describe.skipIf(!hasFfmpeg)('recording with FFmpeg', () => {
  const ffmpeg = new Ffmpeg(FFMPEG)
  let folder: string
  let match: CaptureSource & { method: 'input' }
  /** A match of Teamfight Tactics. */
  let rounds: CaptureSource
  /** A raid in Escape from Tarkov. */
  let raid: CaptureSource

  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'litepulse-'))
    const files = [join(folder, 'match.mp4'), join(folder, 'rounds.mp4'), join(folder, 'raid.mp4')]
    await Promise.all([
      makeMatch(files[0], 24, [
        { at: 2, killer: 'me', victim: 'enemy' },
        { at: 4, killer: 'me', victim: 'enemy', headshot: true, names: [90, 130] },
        { at: 6, killer: 'teammate', victim: 'enemy' },
        { at: 12, killer: 'enemy', victim: 'me' },
      ]),
      makeRounds(files[1], 24, [
        { from: 0, place: 2, health: 100 },
        { from: 2, place: 2, health: 100, sign: 'dots' },
        { from: 6, place: 2, health: 100, sign: 'tick' },
        { from: 8, place: 1, health: 12 },
        { from: 10, place: 1, health: 12, sign: 'dots' },
        { from: 13, place: 1, health: 0, sign: 'cross' },
        { from: 15 },
      ]),
      makeRaid(files[2], 36, [
        { from: 0, shows: 'game' },
        { from: 1, shows: 'loading', text: 'LOADING MAP', percent: 50 },
        { from: 2, shows: 'loading', text: 'MATCHING' },
        { from: 3, shows: 'loading', text: 'LOADING OBJECTS', percent: 50 },
        { from: 4, shows: 'loading', text: 'AWAITING' },
        { from: 6, shows: 'loading', text: 'OTHER PLAYERS', percent: 50 },
        { from: 8, shows: 'countdown' },
        { from: 10, shows: 'black' },
        { from: 11, shows: 'game' },
        { from: 22, shows: 'black' },
        { from: 25, shows: 'dead' },
        { from: 26, shows: 'kills', times: ['00:00:09', '00:00:11'] },
        { from: 28, shows: 'game' },
      ]),
    ])
    const capture = { width: 1280, height: 720 }
    match = { method: 'input', args: ['-re', '-i', files[0]], capture }
    rounds = { method: 'input', args: ['-re', '-i', files[1]], capture }
    raid = { method: 'input', args: ['-re', '-i', files[2]], capture }
  }, 60_000)
  afterAll(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }))

  async function tools(name: string, changes: (rules: GameSettings) => void) {
    const noCap = () => ({ cap: 1e12, recordingsFirst: false, keepDays: { clip: 0, recording: 0 } })
    const library = new Library({ folder: join(folder, name), ffmpeg, rules: noCap })
    await library.load()
    const rules = structuredClone(DEFAULT_GAME_SETTINGS.valorant)
    changes(rules)
    const problems: unknown[] = []
    const saved: Video[] = []
    const all: RecordingTools = {
      ffmpeg,
      scaler: 'cpu',
      encoder: SOFTWARE_ENCODER,
      library,
      pack: valorant,
      settings: { fps: 60, quality: 'small' },
      rules: () => rules,
      sound: hum,
      onChange: () => {},
      onClipSaved: (clip) => saved.push(clip),
      onBlind: (error) => problems.push(error),
      onProblem: (_, error) => problems.push(error),
    }
    return { ...all, problems, saved }
  }

  it.concurrent('records a match, spots what happens and cuts clips along the way', async () => {
    const all = await tools('match', ({ autoClip }) => {
      Object.assign(autoClip, { minKills: 2, deaths: true })
      Object.assign(autoClip, { secondsBefore: 2, secondsAfter: 2, streakGap: 3 })
    })
    const recording = await LiveRecording.start('valorant', match, all)
    await sleep(15_000)
    // The double kill is long over, so its clip is there while the match goes on.
    expect(all.library.list().map((v) => v.title)).toContain('Double kill')
    // biome-ignore lint/complexity/useLiteralKeys: The recorder is private.
    const pressedAt = recording['recorder'].time
    expect(recording.clipLastSeconds(2)).toBeCloseTo(2, 5)
    await sleep(3500)
    await recording.finish()

    expect(all.problems).toEqual([])
    const videos = all.library.list()
    const [full] = videos.filter((video) => video.kind === 'recording')
    const [double, death, requested] = videos.filter((video) => video.kind === 'clip').reverse()
    expect(videos).toHaveLength(4)
    expect(full.duration).toBeGreaterThan(17)
    expect(full.unfinished).toBeUndefined()
    const kinds = full.events.map((event) => event.kind)
    expect(kinds).toEqual(['kill', 'kill', 'death', 'bookmark'])
    for (const [i, time] of [2, 4, 12, pressedAt].entries()) {
      expect(Math.abs(full.events[i].time - time)).toBeLessThan(0.5)
    }
    expect([double.title, death.title, requested.title]).toEqual(['Double kill', 'Death', 'Clip'])
    expect(all.saved.map((clip) => clip.id)).toEqual([requested.id])
    expect(double.duration).toBeCloseTo(6, 0)
    expect(double.events.map((event) => event.headshot)).toEqual([false, true])
    expect(death.events).toHaveLength(1)

    for (const video of videos) {
      const info = await ffmpeg.probe(all.library.pathOf(video))
      expect(info).toMatchObject({ width: 1280, height: 720, hasAudio: true })
      expect(Math.abs(info.duration - video.duration)).toBeLessThan(0.2)
    }
  })

  it.concurrent('keeps only the clips when full recordings are not wanted', async () => {
    const all = await tools('clips', (rules) => {
      rules.keepRecording = false
      Object.assign(rules.autoClip, { minKills: 1, secondsBefore: 2, secondsAfter: 1 })
    })
    const recording = await LiveRecording.start('valorant', match, all)
    // The match ends while both kills are still in the feed.
    await sleep(6500)
    await recording.finish()
    expect(all.problems).toEqual([])
    expect(all.library.list().map((v) => v.title)).toEqual(['Double kill'])
  })

  it.concurrent('follows a match of Teamfight Tactics', async () => {
    const all = await tools('rounds', ({ autoClip }) => {
      Object.assign(autoClip, { roundsWon: true, secondsBefore: 1, secondsAfter: 1 })
    })
    const recording = await LiveRecording.start('tft', rounds, { ...all, pack: tft })
    await sleep(20_500)
    await recording.finish()

    expect(all.problems).toEqual([])
    const videos = all.library.list()
    const [full] = videos.filter((video) => video.kind === 'recording')
    expect(full.events.map((event) => event.kind)).toEqual(['win', 'knockout'])
    const times = full.events.flatMap(({ start = 0, time }) => [start, time])
    for (const [i, time] of [2, 6, 10, 14.5].entries()) {
      expect(Math.abs(times[i] - time)).toBeLessThan(1)
    }
    const clips = videos.filter((video) => video.kind === 'clip').reverse()
    expect(clips.map((clip) => clip.title)).toEqual(['Round won', 'Knocked out'])
    // From the start of the fight.
    expect(clips[0].duration).toBeGreaterThan(5)
  })

  it.concurrent('adds the kills of a raid to clips from before it was over', async () => {
    const all = await tools('raid', ({ autoClip }) => {
      Object.assign(autoClip, { minKills: 2, secondsBefore: 2, secondsAfter: 1 })
    })
    const recording = await LiveRecording.start('tarkov', raid, { ...all, pack: tarkov })
    await sleep(18_500)
    recording.clipLastSeconds(8)
    recording.clipLastSeconds(7)
    await sleep(3500)
    expect(all.saved.map(({ title, events }) => [title, events])).toEqual([
      ['Clip', []],
      ['Clip', []],
    ])
    const [first, renamed] = all.saved
    await all.library.update(renamed.id, { title: 'Nice shots' })
    await sleep(11_000)
    await recording.finish()

    expect(all.problems).toEqual([])
    const videos = all.library.list()
    const [full] = videos.filter((video) => video.kind === 'recording')
    const found = full.events.filter(({ kind }) => kind !== 'bookmark')
    expect(found.map(({ kind }) => kind)).toEqual(['kill', 'kill', 'death'])
    for (const [i, time] of [13.8, 15.8, 21].entries()) {
      expect(Math.abs(found[i].time - time)).toBeLessThan(0.5)
    }
    expect(all.library.get(first.id)).toMatchObject({ title: 'Double kill' })
    expect(all.library.get(renamed.id)).toMatchObject({ title: 'Nice shots' })
    for (const { id } of all.saved) expect(all.library.get(id)?.events).toHaveLength(2)
    // The auto-clip comes after the raid.
    const clips = videos.filter((video) => video.kind === 'clip')
    expect(clips.filter((clip) => clip.title === 'Double kill')).toHaveLength(2)
  }, 60_000)

  it.concurrent('leaves out a pause, with everything in step', async () => {
    const all = await tools('pause', () => {})
    const game = await playSignals(30)
    const source: CaptureSource = {
      ...{ method: 'input', args: game.args },
      capture: { width: 640, height: 360 },
    }
    const times: number[] = []
    // Finds something in every picture, but only at first and after the pause.
    const look = (_: unknown, time: number): GameEvent[] => {
      const isNew = times.length === 0 ? time > 2 : time > times[0] + 8 && times.length === 1
      if (!isNew) return []
      times.push(time)
      return [{ kind: 'kill', time }]
    }
    const pack = { ...valorant, createDetector: () => ({ look, flush: () => [] }) }
    const options = { ...all, pack, sound: game.sound, settings: { ...all.settings, fps: 30 } }
    const recording = await LiveRecording.start('valorant', source, options as RecordingTools)
    await sleep(8000)
    // What comes more than 5 seconds after that isn't kept.
    await recording.pause(recording.startedAt + 1500)
    expect(recording.isPaused).toBe(true)
    await sleep(3000)
    await recording.resume(game.sound)
    await sleep(5000)
    recording.clipLastSeconds(20)
    await sleep(3000)
    const { duration } = await recording.finish()
    game.stop()

    expect(all.problems).toEqual([])
    const [full] = all.library.list().filter((video) => video.kind === 'recording')
    const file = all.library.pathOf(full)
    expect((await ffmpeg.probe(file)).duration).toBeCloseTo(duration, 1)
    expect(duration).toBeGreaterThan(14)
    expect(duration).toBeLessThan(17)
    const [first, second] = full.events
    expect(first.time).toBeCloseTo(times[0], 1)
    // The pause and the end of the first part are gone.
    expect(times[1] - second.time).toBeGreaterThan(4)
    // It happened right after that.
    expect(second.time).toBeCloseTo(6.5, 1)
    // It only goes back to the pause.
    expect(all.saved[0].duration).toBeLessThan(7)
    const signals = await findSignals(ffmpeg, file)
    expect(signals.length).toBeGreaterThan(8)
    for (const { delay } of signals) expect(Math.abs(delay)).toBeLessThan(0.025)
    expect(await readdir(join(folder, 'pause', 'Recordings'))).toHaveLength(1)
  }, 60_000)

  it.concurrent('goes on when it can no longer tell what happens in the game', async () => {
    const all = await tools('changed', () => {})
    const fail = () => {
      throw new Error('This game has changed.')
    }
    const createDetector = () => ({ look: fail, flush: fail })
    const pack = { ...valorant, createDetector }
    const recording = await LiveRecording.start('valorant', match, { ...all, pack })
    await sleep(4000)
    recording.clipLastSeconds(2)
    await recording.finish()
    expect(all.problems).toEqual([new Error('This game has changed.')])
    expect(all.library.list().map((video) => video.title)).toEqual(['Clip', 'VALORANT'])
  })

  it.concurrent('leaves out what the game does after the recording has ended', async () => {
    const all = await tools('late', ({ autoClip }) => {
      autoClip.minKills = 1
    })
    const events: GameEvent[] = [
      { kind: 'kill', time: 1 },
      { kind: 'death', time: 60 },
    ]
    const pack = { ...valorant, createDetector: () => ({ look: () => [], flush: () => events }) }
    const recording = await LiveRecording.start('valorant', match, { ...all, pack })
    await sleep(3000)
    await recording.finish()
    const found = all.library.list().map((video) => video.events.map((event) => event.kind))
    expect(found).toEqual([['kill'], ['kill']])
  })

  it.concurrent('saves the recording when FFmpeg is killed', async () => {
    const all = await tools('killed', () => {})
    const recording = await LiveRecording.start('valorant', match, all)
    await sleep(6500)
    // biome-ignore lint/complexity/useLiteralKeys: The process is private.
    recording['recorder']['process'].kill('SIGKILL')
    expect(await recording.ended).toMatchObject({ wasStopped: false, isComplete: false })
    await recording.finish()
    const videos = all.library.list()
    expect(videos.map((v) => v.title).sort()).toEqual(['Double kill', 'VALORANT'])
    const [full] = videos.filter((video) => video.kind === 'recording')
    expect(full.duration).toBeGreaterThan(4)
    expect(full.events).toHaveLength(2)
  })

  it.concurrent('goes by the time of the video when FFmpeg falls behind', async () => {
    const all = await tools('slow', ({ autoClip }) => {
      Object.assign(autoClip, { minKills: 1, secondsBefore: 2, secondsAfter: 1 })
    })
    const file = join(folder, 'match.mp4')
    // Rows stay in the kill feed for far longer than they should by the computer's clock.
    const source = { ...match, args: ['-readrate', '0.6', '-i', file] }
    const recording = await LiveRecording.start('valorant', source, { ...all, sound: undefined })
    await sleep(18_000)
    await recording.finish()
    const [full] = all.library.list().filter((video) => video.kind === 'recording')
    expect(full.events.map((event) => event.kind)).toEqual(['kill', 'kill'])
    expect(full.events[0].time).toBeCloseTo(2, 0)
    expect(full.events[1].time).toBeCloseTo(4, 0)
  })

  it.concurrent('explains why a recording could not start', async () => {
    const all = await tools('broken', () => {})
    const args = ['-i', join(folder, 'missing.mp4')]
    const source: CaptureSource = { method: 'input', args, capture: { width: 640, height: 360 } }
    await expect(LiveRecording.start('valorant', source, all)).rejects.toThrow('missing.mp4')
    expect(all.library.list()).toEqual([])
    expect(await readdir(join(folder, 'broken', 'Recordings'))).toEqual([])
  })

  it.concurrent('copies and joins parts of a video', async () => {
    const source = join(folder, 'match.mp4')
    const copy = join(folder, 'copy.mp4')
    await copyPart(ffmpeg, source, { start: 4.25, end: 7 }, copy)
    expect((await ffmpeg.probe(copy)).duration).toBeCloseTo(2.75, 1)

    const joined = join(folder, 'joined.mp4')
    const seconds: number[] = []
    await joinParts(ffmpeg, {
      source,
      parts: [
        { start: 1, end: 3 },
        { start: 20, end: 21.5 },
      ],
      hasAudio: false,
      encoder: SOFTWARE_ENCODER,
      format: { width: 1280, height: 720, fps: 30, quality: 'small' },
      target: joined,
      onProgress: (time) => seconds.push(time),
    })
    expect(await ffmpeg.probe(joined)).toMatchObject({ width: 1280, height: 720 })
    expect((await ffmpeg.probe(joined)).duration).toBeCloseTo(3.5, 1)
    expect(seconds.at(-1)).toBeGreaterThan(3)
  })
})
