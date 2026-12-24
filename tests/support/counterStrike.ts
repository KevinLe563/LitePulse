import { readFile } from 'node:fs/promises'
import { request } from 'node:http'

export const PLAYER = '76561197960287930'
export const FRIEND = '76561197960265728'

const FRESH = { health: 100, roundKills: 0, roundHeadshots: 0 }

/**
 * Tells LitePulse about a match the way Counter-Strike 2 does. Every message has all numbers,
 * but only of the player who can be seen. The next one waits for an answer to the last one.
 */
export class CounterStrike {
  phase = 'warmup'
  isInMenu = true
  /** Whoever can be seen. */
  watched = PLAYER
  private readonly port: number
  private numbers = { ...FRESH, kills: 0, assists: 0, deaths: 0 }

  constructor(port: number) {
    this.port = port
  }

  /** Reads where to send the messages from a file, as the game does when it starts. */
  static async start(file: string): Promise<CounterStrike> {
    const [, address] = (await readFile(file, 'utf8')).match(/"uri"\s+"(.+)"/) ?? []
    return new CounterStrike(Number(new URL(address).port))
  }

  /** The player joins a match, or comes back to one. */
  async join(numbers: Partial<typeof this.numbers> = {}, phase = 'live'): Promise<void> {
    this.phase = phase
    this.isInMenu = false
    await this.change({ ...FRESH, ...numbers })
  }

  async leave(): Promise<void> {
    this.isInMenu = true
    await this.change({ ...FRESH, health: 0, kills: 0, assists: 0, deaths: 0 })
  }

  /** What stays the same is still sent. */
  async change(numbers: Partial<typeof this.numbers> = {}): Promise<void> {
    this.numbers = { ...this.numbers, ...numbers }
    await this.send(this.message)
  }

  async kill(amount = 1, headshots = 0): Promise<void> {
    const { kills, roundKills, roundHeadshots } = this.numbers
    await this.change({
      kills: kills + amount,
      roundKills: roundKills + amount,
      roundHeadshots: roundHeadshots + headshots,
    })
  }

  async assist(): Promise<void> {
    await this.change({ assists: this.numbers.assists + 1 })
  }

  async die(): Promise<void> {
    await this.change({ health: 0, deaths: this.numbers.deaths + 1 })
  }

  async watch(player: string): Promise<void> {
    this.watched = player
    await this.change()
  }

  async startRound(): Promise<void> {
    this.watched = PLAYER
    await this.change(FRESH)
  }

  send(message: unknown, headers = {}): Promise<void> {
    return new Promise((resolve, reject) => {
      const options = { port: this.port, method: 'POST', headers }
      const sending = request(options, (response) => response.resume().on('end', resolve))
      // A new recording may just have closed the connection to the last one.
      sending.on('error', (error) =>
        sending.reusedSocket ? resolve(this.send(message, headers)) : reject(error),
      )
      sending.end(typeof message === 'string' ? message : JSON.stringify(message))
    })
  }

  /** Teammates have numbers of their own, which are high enough to be noticed. */
  get message() {
    const { health, roundKills, roundHeadshots, ...stats } = this.numbers
    const isPlayer = this.watched === PLAYER
    const state = { health, armor: 0, money: 800, round_kills: roundKills }
    const friend = { health: 55, round_kills: 4, round_killhs: 3 }
    return {
      provider: { name: 'Counter-Strike: Global Offensive', appid: 730, steamid: PLAYER },
      player: {
        steamid: this.watched,
        activity: this.isInMenu ? 'menu' : 'playing',
        ...(!this.isInMenu && {
          team: 'CT',
          state: isPlayer ? { ...state, round_killhs: roundHeadshots } : friend,
          match_stats: isPlayer ? { ...stats, mvps: 0, score: 0 } : { kills: 30, assists: 9 },
        }),
      },
      ...(!this.isInMenu && { map: { mode: 'premier', name: 'de_mirage', phase: this.phase } }),
    }
  }
}
