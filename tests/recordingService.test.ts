import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { type CaptureSource, captureArgs, type Size } from '../src/main/ffmpeg/capture.ts'
import { SOFTWARE_ENCODER } from '../src/main/ffmpeg/encoders.ts'
import { Ffmpeg } from '../src/main/ffmpeg/ffmpeg.ts'
import valorant from '../src/main/games/valorant/index.ts'
import { Library } from '../src/main/library/library.ts'
import { chooseSource, type SourceSettings } from '../src/main/recording/chooseSource.ts'
import type { RecordingResult } from '../src/main/recording/liveRecording.ts'
import { RecordingService } from '../src/main/recording/recordingService.ts'
import type { RunningGame } from '../src/main/recording/runningGame.ts'
import type { GameId } from '../src/shared/games.ts'
import type { Video } from '../src/shared/library.ts'
import { DEFAULT_GAME_SETTINGS, type Settings, settingsSchema } from '../src/shared/settings.ts'
import { FFMPEG, hasFfmpeg, makeMatch } from './support/ffmpeg.ts'

const SIZE = { width: 1280, height: 720 }
const game = (processId: number, handle = 1, id: GameId = 'valorant'): RunningGame => ({
  game: id,
  processId,
  window: {
    handle,
    isMinimized: false,
    isActive: true,
    size: SIZE,
    screen: { x: 0, y: 0, ...SIZE, output: 0 },
  },
})

describe('chooseSource', () => {
  const window = {
    handle: 42,
    isMinimized: false,
    isActive: true,
    size: { width: 1600, height: 900 },
    screen: { x: 0, y: 0, width: 2560, height: 1440, output: 1 },
  }
  const choose = (
    captureMethod: Settings['captureMethod'],
    build: number,
    failures = 0,
    fps: Settings['fps'] = 60,
  ) =>
    chooseSource(
      window,
      { captureMethod, maxHeight: 1080, fps, cropSides: false },
      failures,
      `10.0.${build}`,
    )

  it('records the window on Windows 11 and the screen on Windows 10', () => {
    expect(choose('auto', 26_100)).toEqual({
      method: 'window',
      handle: 42,
      sides: 0,
      whole: { width: 1600, height: 900 },
      capture: { width: 1600, height: 900 },
    })
    expect(choose('auto', 19_045)).toEqual({
      method: 'screen',
      output: 1,
      screen: window.screen,
      sides: 0,
      whole: { width: 1920, height: 1080 },
      capture: { width: 1920, height: 1080 },
    })
  })

  it('needs a recent Windows 11 to record the window at 120 frames per second', () => {
    expect(choose('auto', 22_631, 0, 60).method).toBe('window')
    expect(choose('auto', 22_631, 0, 120).method).toBe('screen')
    expect(choose('auto', 26_100, 0, 120).method).toBe('window')
  })

  it('tries the other way after a failure, unless the player has chosen', () => {
    expect(choose('auto', 26_100, 1).method).toBe('screen')
    expect(choose('auto', 19_045, 1).method).toBe('window')
    expect(choose('window', 19_045, 1).method).toBe('window')
    expect(choose('screen', 26_100, 1).method).toBe('screen')
  })
})

describe('leaving out the sides', () => {
  const choose = (
    captureMethod: 'window' | 'screen',
    size: Size,
    screen = size,
    settings: Partial<SourceSettings> = {},
  ) => {
    const place = { x: 0, y: 0, output: 0, ...screen }
    const window = { handle: 1, isMinimized: false, isActive: true, size, screen: place }
    const all = { captureMethod, maxHeight: 1080, fps: 60, cropSides: true, ...settings } as const
    const { sides, capture } = chooseSource(window, all, 0) as CaptureSource & { sides: number }
    return [sides, capture.width, capture.height]
  }
  const wide = { width: 3840, height: 1080 }

  it('keeps the 16:9 picture in the middle of a wide window or screen', () => {
    for (const method of ['window', 'screen'] as const) {
      expect(choose(method, wide)).toEqual([960, 1920, 1080])
      expect(choose(method, { width: 3440, height: 1440 })).toEqual([440, 1920, 1080])
      expect(choose(method, { width: 2560, height: 1440 })).toEqual([0, 1920, 1080])
      expect(choose(method, { width: 1280, height: 1024 })).toEqual([0, 1280, 1024])
      expect(choose(method, wide, wide, { cropSides: false })).toEqual([0, 3840, 1080])
    }
  })

  it('gives the game as much space as with the sides', () => {
    const bitrate = (cropSides: boolean) => {
      const screen = { x: 0, y: 0, output: 0, ...wide }
      const window = { handle: 1, isMinimized: false, isActive: true, size: wide, screen }
      const settings = { captureMethod: 'window', maxHeight: 1080, fps: 120, cropSides } as const
      const args = captureArgs({
        source: chooseSource(window, settings, 0),
        ...{ scaler: 'cpu', encoder: SOFTWARE_ENCODER, fps: 120, quality: 'balanced' },
        ...{ view: valorant.view, looksPerSecond: 5, file: 'video.mp4' },
      })
      return args[args.indexOf('-b:v') + 1]
    }
    expect(bitrate(true)).toBe(bitrate(false))
  })

  it('records the whole screen if the game is only on a part of it', () => {
    expect(choose('screen', { width: 1920, height: 1080 }, wide)).toEqual([0, 3840, 1080])
  })
})

describe.skipIf(!hasFfmpeg)('RecordingService', () => {
  const ffmpeg = new Ffmpeg(FFMPEG)
  let folder: string
  let match: string

  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'litepulse-'))
    match = join(folder, 'match.mp4')
    await makeMatch(match, 40, [{ at: 2, killer: 'me', victim: 'enemy' }])
  }, 60_000)
  afterAll(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }))

  /** A service that watches a game which the test opens and closes. */
  async function watch(name: string, source: () => string, idleAfter = 60) {
    const rules = () => ({ cap: 1e12, recordingsFirst: false, keepDays: { clip: 0, recording: 0 } })
    const library = new Library({ folder: join(folder, name), ffmpeg, rules })
    await library.load()
    const own = structuredClone(DEFAULT_GAME_SETTINGS.valorant)
    own.autoClip.minKills = 1
    const settings = settingsSchema.parse({ quality: 'small', games: { valorant: own } })
    const world = {
      running: undefined as RunningGame | undefined,
      others: [] as RunningGame[],
      results: [] as RecordingResult[],
      problems: [] as string[],
      starts: 0,
      launches: [] as GameId[],
      greetings: 0,
      idleTime: 0,
      clips: [] as Video[],
    }
    const service = new RecordingService({
      findGames: () => [...world.others, ...(world.running ? [world.running] : [])],
      chooseSource: (): CaptureSource => {
        world.starts++
        return { method: 'input', args: ['-re', '-i', source()], capture: SIZE }
      },
      settings: () => settings,
      idleTime: () => world.idleTime,
      idleAfter,
      loadPack: async () => valorant,
      tools: async () => ({ ffmpeg, scaler: 'cpu', encoder: SOFTWARE_ENCODER, library }),
      chooseSound: () => undefined,
      onStatus: () => {},
      onLaunched: (id) => world.launches.push(id),
      onStarted: () => world.greetings++,
      onClipSaved: (clip) => world.clips.push(clip),
      onFinished: (result) => world.results.push(result),
      onBlind: (game) => world.problems.push(`Blind in ${game}`),
      onProblem: (message) => world.problems.push(message),
    })
    service.start()
    const reach = (state: string) =>
      vi.waitFor(() => expect(service.status.state).toBe(state), { timeout: 15_000 })
    return { world, settings, service, library, reach }
  }

  it.concurrent('records from the launch of a game until it closes', async () => {
    const { world, settings, service, library, reach } = await watch('launch', () => match)
    expect(service.status.state).toBe('waiting')
    expect(service.clipNow()).toBeUndefined()

    world.running = game(100)
    await reach('recording')
    await vi.waitFor(() => expect(service.status).toMatchObject({ events: { kill: 1 } }), {
      timeout: 15_000,
    })
    const clip = service.clipNow()
    expect(clip).toMatchObject({ game: 'valorant', window: { handle: 1 } })
    // The recording is still shorter than that.
    expect(clip?.seconds).toBeGreaterThan(1.5)
    expect(clip?.seconds).toBeLessThan(settings.clipHotkeySeconds)

    world.running = undefined
    await reach('waiting')
    expect(world.results).toMatchObject([{ game: 'valorant', clips: 2, isKept: true }])
    // The hotkey was pressed right after the kill, so both clips show it.
    const titles = library.list().map((video) => video.title)
    expect(titles.sort()).toEqual(['Kill', 'Kill', 'VALORANT'])
    expect(world.clips).toHaveLength(1)
    expect(world.problems).toEqual([])
    await service.shutDown()
  })

  it.concurrent('leaves a game alone once the player stops the recording', async () => {
    const { world, service, reach } = await watch('stop', () => match)
    world.running = game(200)
    await reach('recording')
    service.stopRecording()
    await reach('stopped')
    service.resumeRecording()
    await reach('recording')

    service.stopRecording()
    world.running = game(201)
    await reach('recording')
    expect(world.starts).toBe(3)
    // The player is only told about it when the game has just been launched.
    expect(world.greetings).toBe(2)
    await service.shutDown()
    expect(service.status.state).not.toBe('recording')
  })

  /** A game whose window has some size, and that the player may have left for another window. */
  const resized = (id: number, size: Size, isActive = true, isMinimized = false): RunningGame => {
    const running = game(id, id)
    const window = running.window && { ...running.window, size, isActive, isMinimized }
    return { ...running, window }
  }
  const OTHER_SIZE = { width: 640, height: 360 }

  it.concurrent('goes on when the window gets another size', async () => {
    const { world, service, reach } = await watch('size', () => match)
    world.running = resized(700, SIZE)
    await reach('recording')
    world.running = resized(700, OTHER_SIZE)
    await sleep(9000)
    expect(world.starts).toBe(1)
    await service.shutDown()
  })

  it.concurrent('only starts over for a new size without the sides, once the player is back', async () => {
    const { world, settings, service, reach } = await watch('sides', () => match)
    settings.games.valorant = { ...DEFAULT_GAME_SETTINGS.valorant, cropSides: true }
    world.running = resized(701, SIZE)
    await reach('recording')
    world.running = resized(701, { width: 0, height: 0 }, true, true)
    await sleep(2500)
    world.running = resized(701, OTHER_SIZE, false)
    await sleep(7000)
    // The game can be a little late to get its size back.
    world.running = resized(701, OTHER_SIZE)
    await sleep(2500)
    world.running = resized(701, SIZE)
    await sleep(2500)
    expect(world.starts).toBe(1)

    world.running = resized(701, OTHER_SIZE)
    await vi.waitFor(() => expect(world.starts).toBe(2), { timeout: 15_000 })
    await service.shutDown()
  })

  it.concurrent('pauses while the player is away, and makes one recording of it', async () => {
    const { world, service, library, reach } = await watch('idle', () => match, 5)
    world.running = game(800)
    await reach('recording')
    // The kill at the start counts as well.
    world.idleTime = 1000
    await reach('paused')
    expect(service.clipNow()).toBeUndefined()
    await sleep(4000)
    // Using another window isn't playing.
    const { window } = game(800)
    world.running = { ...game(800), window: window && { ...window, isActive: false } }
    world.idleTime = 0
    await sleep(2500)
    expect(service.status.state).toBe('paused')
    world.running = game(800)
    await reach('recording')
    await sleep(3000)
    world.running = undefined
    await reach('waiting')

    expect(world.greetings).toBe(1)
    expect(world.results).toHaveLength(1)
    expect(world.problems).toEqual([])
    const recordings = library.list().filter((video) => video.kind === 'recording')
    expect(recordings).toHaveLength(1)
    // The video starts again after the pause, so the kill is in there twice.
    expect(recordings[0].events.map((event) => event.kind)).toEqual(['kill', 'kill'])
    expect(await readdir(join(library.folder, 'Recordings'))).toHaveLength(1)
    await service.shutDown()
  })

  it.concurrent('goes on in the same recording once the window has its size back', async () => {
    const { world, settings, service, reach } = await watch('back', () => match, 5)
    settings.games.valorant = { ...DEFAULT_GAME_SETTINGS.valorant, cropSides: true }
    world.running = resized(802, SIZE)
    await reach('recording')
    world.running = resized(802, { width: 0, height: 0 }, false, true)
    await reach('paused')
    world.running = resized(802, OTHER_SIZE)
    await sleep(2500)
    expect(service.status.state).toBe('paused')
    world.running = resized(802, SIZE)
    await reach('recording')
    await service.shutDown()
    expect(world.results).toHaveLength(1)
  })

  it.concurrent('records everything if the player wants that', async () => {
    const { world, settings, service, reach } = await watch('everything', () => match, 5)
    settings.games.valorant = { ...DEFAULT_GAME_SETTINGS.valorant, pauseWhenIdle: false }
    world.idleTime = 1000
    world.running = game(801)
    await reach('recording')
    await sleep(9000)
    expect(service.status.state).toBe('recording')
    await service.shutDown()
  })

  it.concurrent('leaves a game alone that should not be recorded', async () => {
    const { world, settings, service } = await watch('off', () => match)
    settings.games.valorant = { ...DEFAULT_GAME_SETTINGS.valorant, record: false }
    expect(service.isBusy).toBe(false)
    world.running = game(500)
    // The app must not update itself during the game, even though nothing is recorded.
    await vi.waitFor(() => expect(service.isBusy).toBe(true), { timeout: 15_000 })
    expect(service.status.state).toBe('waiting')
    expect(world.starts).toBe(0)
    world.running = undefined
    await vi.waitFor(() => expect(service.isBusy).toBe(false), { timeout: 15_000 })
    await service.shutDown()
  })

  it.concurrent('records the right one of several games', async () => {
    const { world, settings, service, reach } = await watch('several', () => match)
    // The player hasn't downloaded League of Legends.
    world.others = [game(600, 6, 'league')]
    await vi.waitFor(() => expect(world.launches).toEqual(['league']), { timeout: 15_000 })
    expect(service.status.state).toBe('waiting')
    world.running = game(601)
    await reach('recording')
    expect(service.status).toMatchObject({ game: 'valorant' })
    expect(world.launches).toEqual(['league', 'valorant'])

    // It stays with the first game, and only ends when the player removes that.
    settings.games.league = DEFAULT_GAME_SETTINGS.league
    await sleep(3000)
    expect(service.status).toMatchObject({ game: 'valorant' })
    settings.games.valorant = undefined
    const isLeague = () => expect(service.status).toMatchObject({ game: 'league' })
    await vi.waitFor(isLeague, { timeout: 15_000 })
    await reach('recording')
    expect(world.launches).toHaveLength(2)
    await service.shutDown()
    // Both are saved at the same time, so either can be the first to be done.
    expect(world.results.map((result) => result.game).toSorted()).toEqual(['league', 'valorant'])
    expect(world.problems).toEqual([])
  })

  it.concurrent('starts over when the game opens another window', async () => {
    const { world, service, reach } = await watch('window', () => match)
    world.running = game(300, 1)
    await reach('recording')
    world.running = game(300, 2)
    await vi.waitFor(() => expect(world.starts).toBe(2), { timeout: 15_000 })
    await reach('recording')
    await service.shutDown()
  })

  it.concurrent('keeps trying when recording fails, and tells the player once', async () => {
    let source = 'missing.mp4'
    const { world, service, reach } = await watch('fail', () => source)
    world.running = game(400)
    await vi.waitFor(() => expect(world.starts).toBe(3), { timeout: 20_000 })
    expect(world.problems).toEqual(["Couldn't record your game"])
    expect(service.status.problem).toBe(world.problems[0])

    source = match
    service.resumeRecording()
    await reach('recording')
    expect(service.status.problem).toBeUndefined()
    await service.shutDown()
  })
})
