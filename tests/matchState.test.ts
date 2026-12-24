import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { connect, disconnect } from '../src/main/games/cs2/integration.ts'
import { MatchState } from '../src/main/games/cs2/matchState.ts'
import type { GameEvent } from '../src/shared/events.ts'
import { CounterStrike, FRIEND, PLAYER } from './support/counterStrike.ts'

const IMAGE = { width: 0, height: 0, data: new Uint8Array() }

describe('events in Counter-Strike 2', () => {
  let game: CounterStrike
  let detector: MatchState
  let port: number
  let recordingSince: number

  /** Seconds since the recording started. */
  const videoTime = () => (performance.now() - recordingSince) / 1000
  /** The picture is late, which must not matter. */
  const look = () => detector.look(IMAGE, videoTime() - 0.7, videoTime())
  const kinds = (events: GameEvent[]) =>
    events.map(({ kind, headshot }) => (headshot ? 'headshot' : kind))

  beforeEach(async () => {
    port = await findPort()
    detector = new MatchState(port)
    game = new CounterStrike(port)
    recordingSince = performance.now()
  })
  afterEach(() => detector.flush())

  it('are kills, deaths and assists of the player', async () => {
    await game.leave()
    await game.join()
    await game.kill()
    await game.assist()
    await game.kill(1, 1)
    await game.change({ health: 40 })
    // A grenade can hit several players at once.
    await game.kill(3, 1)
    await game.die()
    const expected = ['kill', 'assist', 'headshot', 'headshot', 'kill', 'kill', 'death']
    expect(kinds(look())).toEqual(expected)
    expect(look()).toEqual([])
  })

  it('have the time at which the game has told about them', async () => {
    await game.join()
    const times: number[] = []
    for (const pause of [300, 60, 700]) {
      await sleep(pause)
      times.push(videoTime())
      await game.kill()
    }
    await sleep(400)
    const found = look().map(({ time }) => time)
    expect(found).toHaveLength(3)
    for (const [i, time] of found.entries()) expect(Math.abs(time - times[i])).toBeLessThan(0.05)

    // What happens after the last look counts too.
    await sleep(100)
    times.push(videoTime())
    await game.die()
    await sleep(200)
    const [death] = detector.flush()
    expect(Math.abs(death.time - times[3])).toBeLessThan(0.05)
  })

  it('leave out what happened before the recording', async () => {
    await game.join({ kills: 12, assists: 4, roundKills: 2 })
    await game.kill()
    recordingSince = performance.now()
    expect(look()).toEqual([])
    await game.kill()
    expect(kinds(look())).toEqual(['kill'])
  })

  it('are nothing that others do while the player watches them', async () => {
    await game.join()
    await game.die()
    // One of the player's grenades is still burning.
    await game.kill()
    await game.watch(FRIEND)
    await game.watch(PLAYER)
    await game.watch(FRIEND)
    await game.startRound()
    await game.kill()
    expect(kinds(look())).toEqual(['death', 'kill', 'kill'])
  })

  it('are not deaths when the game shows the teammates before a round', async () => {
    await game.join()
    await game.watch(FRIEND)
    await game.watch(PLAYER)
    await game.kill()
    expect(kinds(look())).toEqual(['kill'])
  })

  it('are nothing when numbers start again', async () => {
    await game.join({}, 'warmup')
    await game.kill(3, 2)
    await game.die()
    await game.startRound()
    expect(look()).toEqual([])
    await game.join({ kills: 0, deaths: 0 })
    await game.kill(2, 1)
    await game.startRound()
    // The player has hit a teammate.
    await game.change({ kills: 1 })
    await game.change({ kills: 2, roundKills: 1 })
    expect(kinds(look())).toEqual(['headshot', 'kill', 'kill'])
  })

  it('are nothing when the player comes back to a match', async () => {
    await game.join()
    await game.kill()
    await game.leave()
    await game.join({ health: 0 })
    await game.change({ kills: 9, assists: 3, deaths: 5 })
    await game.startRound()
    await game.kill()
    expect(kinds(look())).toEqual(['kill', 'kill'])

    // Between two matches, the game doesn't even say who is playing.
    const { provider } = game.message
    await game.send({ provider })
    await game.join({ health: 0, kills: 20 })
    expect(look()).toEqual([])
  })

  it('also work if the numbers are texts', async () => {
    const message = (kills: string, health: string) => ({
      provider: { steamid: PLAYER },
      map: { phase: 'live' },
      player: {
        steamid: PLAYER,
        state: { health, round_killhs: '0' },
        match_stats: { kills, assists: '0' },
      },
    })
    for (const [kills, health] of [
      ['9', '100'],
      ['10', '7'],
      ['10', '0'],
    ])
      await game.send(message(kills, health))
    expect(kinds(look())).toEqual(['kill', 'death'])
  })

  it('only come from the game', async () => {
    await game.send('Hello?')
    await game.send('null')
    await game.send({ provider: {}, player: {} })
    await game.join()
    const { player, ...message } = game.message
    const faked = { ...message, player: { ...player, match_stats: { kills: 5, assists: 5 } } }
    await game.send(faked, { origin: 'https://example.com' })
    expect(look()).toEqual([])
    await game.kill()
    expect(kinds(look())).toEqual(['kill'])
  })

  it('go to the latest recording', async () => {
    await game.join()
    const old = detector
    detector = new MatchState(port)
    await game.join()
    await game.kill()
    expect(kinds(look())).toEqual(['kill'])
    expect(old.flush()).toEqual([])
    await game.kill()
    expect(kinds(look())).toEqual(['kill'])
  })

  it('are a problem if the game never says anything', async () => {
    const lookAt = (now: number) => detector.look(IMAGE, now, now)
    expect(lookAt(299)).toEqual([])
    expect(() => lookAt(301)).toThrow("The game doesn't say anything.")
    // It may only have taken very long to start.
    await game.leave()
    expect(lookAt(302)).toEqual([])
  })

  it('are a problem if something else is at the same address', async () => {
    const other = createServer()
    const taken = await new Promise<number>((resolve) => {
      other.listen(0, '127.0.0.1', () => resolve((other.address() as AddressInfo).port))
    })
    detector.flush()
    detector = new MatchState(taken)
    await sleep(100)
    expect(look).toThrow('EADDRINUSE')
    other.close()
  })
})

describe('the file that asks Counter-Strike 2 for messages', () => {
  let folder: string
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'litepulse-'))
  })
  afterEach(() => rm(folder, { recursive: true }))

  it('goes into the folder of the game, and only once', async () => {
    const configs = join(folder, 'game', 'csgo', 'cfg')
    const file = join(configs, 'gamestate_integration_litepulse.cfg')
    // The game isn't there, or not completely.
    await expect(connect(folder)).rejects.toThrow('ENOENT')
    await disconnect(folder)

    await mkdir(configs, { recursive: true })
    expect(await connect(folder)).toBe(true)
    const config = await readFile(file, 'utf8')
    expect(config).toContain('"uri" "http://127.0.0.1:29730"')
    expect(await connect(folder)).toBe(false)
    // An older version of LitePulse may have wanted something else.
    await writeFile(file, 'old')
    expect(await connect(folder)).toBe(true)
    expect(await readFile(file, 'utf8')).toBe(config)

    await disconnect(folder)
    await expect(readFile(file)).rejects.toThrow('ENOENT')
  })
})

/** A port that nobody uses. */
async function findPort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  await new Promise((resolve) => server.close(resolve))
  return port
}
