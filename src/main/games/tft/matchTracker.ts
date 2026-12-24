import type { GameEvent } from '../../../shared/events.ts'
import type { OwnRow } from './playerList.ts'

/** How often the tracker needs to see the game. */
export const LOOKS_PER_SECOND = 2

/** The dots of a fight blink, but they are never off for this many looks in a row. */
const FIGHT_GAP = 5 * LOOKS_PER_SECOND
/** The result can take longer to show up, because the row may move to another place then. */
const RESULT_GAP = 15 * LOOKS_PER_SECOND
/** With fewer dots than this, it wasn't a fight. */
const MIN_DOTS = 3
/** After this many looks without a result, the next round has begun. */
const NEXT_ROUND = 3
/** During a match, nothing covers the list for this many looks in a row. */
const MATCH_GAP = 20 * LOOKS_PER_SECOND
/** The same when the recording ends. Many players leave as soon as a match is over. */
const LAST_GAP = 4 * LOOKS_PER_SECOND
/** How long the end of a match takes, at most. In seconds. */
const ENDING = 5

interface Fight {
  start: number
  /** How many looks have shown dots, and how many of them were in a round with monsters. */
  dots: number
  monsters: number
  /** How many looks in a row have shown the row without dots. */
  quiet: number
}

/** Follows a match by the player's own row in the list, and turns it into events. */
export class MatchTracker {
  private fight: Fight | undefined
  /** The result of the last fight, until it is clear whether the match goes on after it. */
  private result: { isWon: boolean; start: number; time: number; lastSeen: number } | undefined
  /** What the last look has shown below the row, since when, and how many looks that was. */
  private sign: OwnRow['fight']
  private signSince = 0
  private repeats = 0
  /** How many looks in a row have shown no health. */
  private zeros = 0
  /** How many looks in a row have shown no list. */
  private misses = 0

  /** When the last fight ended, for as long as the match could be over with it. */
  get undecidedSince(): number | undefined {
    return this.result?.time
  }

  /** @param time When this was seen, in seconds from the start of the video. */
  add(row: OwnRow | undefined, isWithMonsters: boolean, time: number): GameEvent[] {
    if (!row) {
      if (++this.misses <= MATCH_GAP) return []
      this.fight = undefined
      return this.report(true)
    }
    this.misses = 0
    // The match goes on behind whatever is on top of it, but that covers the rest.
    if (row.isDimmed) return []
    this.zeros = row.health === 0 ? this.zeros + 1 : 0
    if (row.fight !== this.sign) {
      this.sign = row.fight
      this.signSince = time
      this.repeats = 0
    }
    this.repeats++

    if (row.fight === 'won' || row.fight === 'lost') {
      this.end(row.fight === 'won', time)
      return []
    }
    if (this.fight) this.fight.quiet++
    if (row.fight === 'open') {
      if (!this.fight || this.fight.quiet > FIGHT_GAP) {
        this.fight = { start: time, dots: 0, monsters: 0, quiet: 0 }
      }
      this.fight.dots++
      this.fight.quiet = 0
      if (isWithMonsters) this.fight.monsters++
    }
    if (!row.fight && this.repeats < NEXT_ROUND) return []
    // Players who are out can go on watching.
    return this.report(this.zeros >= NEXT_ROUND)
  }

  /** The events that were still undecided when the recording ended. */
  flush(): GameEvent[] {
    return this.report(this.misses > LAST_GAP)
  }

  private end(isWon: boolean, time: number): void {
    if (this.result) {
      this.result.lastSeen = time
      return
    }
    const { fight } = this
    // A single look can be wrong. But once a player is out, there may be no other one.
    if (!fight || fight.dots < MIN_DOTS || (this.repeats < 2 && this.zeros === 0)) return
    if (fight.quiet > RESULT_GAP) return
    this.fight = undefined
    // Everybody wins against the monsters.
    if (fight.monsters > fight.dots / 2) return
    this.result = { isWon, start: fight.start, time: this.signSince, lastSeen: time }
  }

  private report(isMatchOver: boolean): GameEvent[] {
    if (!this.result) return []
    const { isWon, start, time, lastSeen } = this.result
    this.result = undefined
    if (!isMatchOver) return [{ kind: isWon ? 'win' : 'loss', time, start }]
    const end = Math.min(lastSeen, time + ENDING)
    return [{ kind: isWon ? 'victory' : 'knockout', time: end, start }]
  }
}
