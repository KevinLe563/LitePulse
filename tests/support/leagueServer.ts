import { createServer, type Server } from 'node:https'
import type { AddressInfo } from 'node:net'
import { makeCertificate } from './certificate.ts'

/** The player has a Riot ID, and the events leave out the tag at its end. */
export const PLAYER = 'Riot Tuxedo'

/**
 * Answers like League of Legends during a match, going by the documentation of Riot:
 * https://developer.riotgames.com/docs/lol#game-client-api
 */
export class LeagueServer {
  /** What the game says about the player. It is empty while watching a replay. */
  playerName = `${PLAYER}#TXC1`
  /** During the loading screen, there is no match to ask about yet. */
  isLoading = false
  private readonly events: Array<Record<string, unknown>> = []
  private readonly server: Server
  private readonly startedAt: number

  /** @param elapsed How many seconds the match has been going on for. */
  static async start(port = 0, elapsed = 0): Promise<LeagueServer> {
    const game = new LeagueServer(elapsed)
    await new Promise<void>((resolve) => game.server.listen(port, '127.0.0.1', resolve))
    return game
  }

  private constructor(elapsed: number) {
    this.startedAt = performance.now() - elapsed * 1000
    this.add('GameStart', {}, 0)
    this.server = createServer(makeCertificate(), ({ url = '' }, response) => {
      const answer = this.isLoading
        ? undefined
        : this.answers()[url.replace('/liveclientdata/', '')]
      response.writeHead(answer === undefined ? 404 : 200, { 'content-type': 'application/json' })
      response.end(JSON.stringify(answer ?? { errorCode: 'RESOURCE_NOT_FOUND', httpStatus: 404 }))
    })
  }

  get address(): string {
    const { port } = this.server.address() as AddressInfo
    return `https://127.0.0.1:${port}/liveclientdata`
  }

  /** Adds an event that happens now, or at another second of the match. */
  add(name: string, details: Record<string, unknown> = {}, time = this.gameTime): void {
    const EventID = this.events.length
    this.events.push({ EventID, EventName: name, EventTime: time, ...details })
  }

  kill(killer: string, victim: string, assisters: string[] = [], time?: number): void {
    const names = { KillerName: killer, VictimName: victim, Assisters: assisters }
    this.add('ChampionKill', names, time)
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections()
    await new Promise((resolve) => this.server.close(resolve))
  }

  private get gameTime(): number {
    return (performance.now() - this.startedAt) / 1000
  }

  private answers(): Record<string, unknown> {
    return {
      activeplayername: this.playerName,
      eventdata: { Events: this.events },
      gamestats: { gameMode: 'CLASSIC', gameTime: this.gameTime, mapName: 'Map11', mapNumber: 11 },
    }
  }
}
