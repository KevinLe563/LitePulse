import { setTimeout as sleep } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MatchEvents } from '../src/main/games/league/matchEvents.ts'
import type { GameEvent } from '../src/shared/events.ts'
import { LeagueServer, PLAYER } from './support/leagueServer.ts'

const IMAGE = { width: 0, height: 0, data: new Uint8Array() }

describe('events in League of Legends', () => {
  let game: LeagueServer
  let detector: MatchEvents
  let events: GameEvent[]
  let recordingSince: number

  /** Seconds since the recording started. */
  const videoTime = () => (performance.now() - recordingSince) / 1000
  /** The picture is late, which must not matter. */
  const look = () => events.push(...detector.look(IMAGE, videoTime() - 0.7, videoTime()))
  /** Keeps looking until this many events have been found, or some more would have been. */
  const waitFor = async (amount: number) => {
    await vi.waitFor(() => {
      look()
      expect(events.length).toBeGreaterThanOrEqual(amount)
    })
    for (let i = 0; i < 5; i++) {
      await sleep(20)
      look()
    }
    expect(events).toHaveLength(amount)
  }

  beforeEach(async () => {
    // The recording starts in the middle of a match.
    game = await LeagueServer.start(0, 600)
    detector = new MatchEvents(game.address)
    events = []
    recordingSince = performance.now()
  })
  afterEach(() => game.stop())

  it('are kills, deaths and assists of the player, and nobody else', async () => {
    game.kill(PLAYER, 'Enemy 1')
    game.add('FirstBlood', { Recipient: PLAYER })
    game.kill('Enemy 2', PLAYER, ['Enemy 3'])
    game.kill('Friend', 'Enemy 2', ['Other friend', PLAYER])
    game.kill('Friend', 'Enemy 3')
    game.kill('Turret_T2_L_03_A', PLAYER)
    game.add('DragonKill', { KillerName: PLAYER, DragonType: 'Elder' })
    game.add('Multikill', { KillerName: PLAYER, KillStreak: 2 })
    await waitFor(4)
    expect(events.map((event) => event.kind)).toEqual(['kill', 'death', 'assist', 'death'])

    game.kill(PLAYER, 'Enemy 1')
    await waitFor(5)
    expect(events[4].kind).toBe('kill')
  })

  it('have the time of the video, and leave out what happened before it', async () => {
    game.kill(PLAYER, 'Enemy 1', [], 300)
    game.kill('Enemy 1', PLAYER, [], 595)
    await sleep(300)
    const killedAt = videoTime()
    game.kill(PLAYER, 'Enemy 2')
    // The game is only asked every now and then.
    await sleep(500)
    await waitFor(1)
    expect(events[0].time).toBeCloseTo(killedAt, 1)
  })

  it('are there once the match has loaded', async () => {
    game.isLoading = true
    look()
    await sleep(100)
    game.isLoading = false
    game.kill(PLAYER, 'Enemy 1')
    await waitFor(1)
  })

  it('are nothing while the player watches somebody else', async () => {
    game.playerName = ''
    game.kill('', 'Enemy 1')
    game.kill('Enemy 1', PLAYER)
    look()
    await waitFor(0)
  })

  it('work with names that have their tag', async () => {
    game.kill(`${PLAYER}#TXC1`, 'Enemy 1#EUW')
    game.kill(`${PLAYER}#OTHER`, 'Enemy 1#EUW')
    await waitFor(1)
  })

  it('are no problem when the game is gone', async () => {
    await game.stop()
    look()
    await sleep(100)
    expect(detector.flush()).toEqual([])
    game = await LeagueServer.start()
  })
})
