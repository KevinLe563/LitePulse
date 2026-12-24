import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { json } from 'node:stream/consumers'
import type { GameEvent } from '../../../shared/events.ts'
import type { EventDetector, RgbImage } from '../detector.ts'
import { PORT } from './integration.ts'

/** The game takes a while to start. After that, it always has something to say. In seconds. */
const LONGEST_SILENCE = 300
/** The game keeps its connection open. In milliseconds, and longer than any of its breaks. */
const IDLE_TIMEOUT = 60_000

/** What the game sends whenever any of this changes. Outside of a match, most of it is missing. */
interface Message {
  /** Whose game it is. */
  provider: { steamid: string }
  map?: { phase: 'warmup' | 'live' | 'intermission' | 'gameover' }
  /** Whoever can be seen. That is somebody else after a death, or while a round is prepared. */
  player?: {
    steamid: string
    state?: { health: number; round_killhs: number }
    match_stats?: { kills: number; assists: number }
  }
}

/** How the player is doing. */
interface Standing {
  health: number
  kills: number
  /** Only the ones in this round. */
  headshots: number
  assists: number
}

type Occurrence = Omit<GameEvent, 'time'>

/** The game only knows one address, so only the latest recording can hear from it. */
let listener: MatchState | undefined

/** Listens to what the game says about the player. */
export class MatchState implements EventDetector {
  private readonly server: Server
  private problem: Error | undefined
  private hasHeard = false
  /** Unknown while somebody else can be seen. */
  private standing: Standing | undefined
  /** What has happened, and when. That is in milliseconds, on the clock of this process. */
  private readonly found: Array<{ what: Occurrence; at: number }> = []
  /** When the video began, on the same clock. It has to be known first. */
  private startedAt = Number.POSITIVE_INFINITY

  constructor(port = PORT) {
    listener?.stop()
    listener = this
    this.server = createServer({ keepAliveTimeout: IDLE_TIMEOUT }, (request, response) =>
      this.receive(request, response),
    )
    this.server.on('error', (error) => {
      this.problem = error
    })
    this.server.listen(port, '127.0.0.1')
  }

  look(_image: RgbImage, _time: number, now: number): GameEvent[] {
    if (this.problem) throw this.problem
    if (!this.hasHeard && now > LONGEST_SILENCE) throw new Error("The game doesn't say anything.")
    this.startedAt = performance.now() - now * 1000
    return this.takeFound()
  }

  flush(): GameEvent[] {
    this.stop()
    return this.takeFound()
  }

  private stop(): void {
    this.server.close()
    this.server.closeAllConnections()
  }

  private takeFound(): GameEvent[] {
    return this.found
      .splice(0)
      .map(({ what, at }) => ({ ...what, time: (at - this.startedAt) / 1000 }))
      .filter(({ time }) => time >= 0)
  }

  private async receive(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const at = performance.now()
    try {
      // Web pages could send something too, but browsers always say which page it is from.
      if (request.headers.origin) return
      this.follow((await json(request)) as Message, at)
      this.hasHeard = true
    } catch {
      // This wasn't the game.
    } finally {
      // The game doesn't send anything else until it has an answer.
      response.end()
    }
  }

  private follow(message: Message, at: number): void {
    const { standing: before } = this
    const now = readStanding(message)
    // Right after the player has come back to a match, the old numbers may still be missing.
    this.standing = before || now?.health ? now : undefined
    // Before a match, everybody is back right after a death. Nobody needs clips of that.
    if (!before || !now || message.map?.phase === 'warmup') return

    const add = (amount: number, what: Occurrence) => {
      for (let i = 0; i < amount; i++) this.found.push({ what, at })
    }
    // These numbers start again with a new match or round, and hitting a teammate takes a kill.
    const kills = now.kills - before.kills
    const headshots = Math.max(0, now.headshots - before.headshots)
    add(Math.min(headshots, kills), { kind: 'kill', headshot: true })
    add(kills - headshots, { kind: 'kill' })
    add(now.assists - before.assists, { kind: 'assist' })
    if (before.health > 0 && now.health === 0) add(1, { kind: 'death' })
  }
}

/** Only while the player takes part in a match, and is the one who can be seen. */
function readStanding({ provider, map, player }: Message): Standing | undefined {
  const { steamid, state, match_stats: stats } = player ?? {}
  if (!map || !state || !stats || steamid !== provider.steamid) return undefined
  return {
    health: Number(state.health),
    kills: Number(stats.kills),
    headshots: Number(state.round_killhs),
    assists: Number(stats.assists),
  }
}
