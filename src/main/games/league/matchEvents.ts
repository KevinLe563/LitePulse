import { Agent, get } from 'node:https'
import { json } from 'node:stream/consumers'
import type { GameEvent } from '../../../shared/events.ts'
import type { EventDetector, RgbImage } from '../detector.ts'

/**
 * During a match, League of Legends tells other programs on the same computer what happens.
 * This is an official feature: https://developer.riotgames.com/docs/lol#game-client-api
 */
const ADDRESS = 'https://127.0.0.1:2999/liveclientdata'

/** The game makes its own certificate, so there is nobody who could vouch for it. */
const agent = new Agent({ keepAlive: true, rejectUnauthorized: false })

interface MatchEvent {
  EventName: string
  /** Seconds since the match began. */
  EventTime: number
  KillerName?: string
  VictimName?: string
  Assisters?: string[]
}

/** Asks the game what has happened to the player. */
export class MatchEvents implements EventDetector {
  private readonly address: string
  /** The player's name, with and without the tag at its end. */
  private names: string[] = []
  /** How many events of the match have been dealt with. */
  private known = 0
  private readonly found: GameEvent[] = []
  private isAsking = false

  constructor(address = ADDRESS) {
    this.address = address
  }

  look(_image: RgbImage, _time: number, now: number): GameEvent[] {
    if (!this.isAsking) void this.askGame(now)
    return this.flush()
  }

  flush(): GameEvent[] {
    return this.found.splice(0)
  }

  private async askGame(videoTime: number): Promise<void> {
    this.isAsking = true
    const askedAt = performance.now()
    try {
      if (this.names.length === 0) {
        const name = await this.ask<string>('activeplayername')
        // Nobody is playing when the game shows a replay or the match of a friend.
        if (!name) return
        this.names = [name, name.split('#')[0]]
      }
      const { Events } = await this.ask<{ Events: MatchEvent[] }>('eventdata')
      if (Events.length === this.known) return
      const { gameTime } = await this.ask<{ gameTime: number }>('gamestats')
      const now = videoTime + (performance.now() - askedAt) / 1000
      for (const event of Events.slice(this.known)) this.add(event, now - gameTime)
      this.known = Events.length
    } catch {
      // The match hasn't begun yet, or it is over.
    } finally {
      this.isAsking = false
    }
  }

  /** @param matchStart When the match began, in the time of the video. */
  private add(event: MatchEvent, matchStart: number): void {
    const { EventName, EventTime, KillerName = '', VictimName = '', Assisters = [] } = event
    const time = matchStart + EventTime
    // The match may have been going on for a while before the recording started.
    if (EventName !== 'ChampionKill' || !(time >= 0)) return
    const isPlayer = (name: string) => this.names.includes(name)
    if (isPlayer(KillerName)) this.found.push({ kind: 'kill', time })
    else if (isPlayer(VictimName)) this.found.push({ kind: 'death', time })
    else if (Assisters.some(isPlayer)) this.found.push({ kind: 'assist', time })
  }

  private ask<Answer>(question: string): Promise<Answer> {
    return new Promise((resolve, reject) => {
      const request = get(`${this.address}/${question}`, { agent, timeout: 1000 }, (response) => {
        if (response.statusCode === 200) resolve(json(response) as Promise<Answer>)
        else request.destroy(new Error(`The game answered with ${response.statusCode}`))
      })
      request.on('timeout', () => request.destroy(new Error('The game did not answer')))
      request.on('error', reject)
    })
  }
}
