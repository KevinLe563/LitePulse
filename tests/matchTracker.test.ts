import { describe, expect, it } from 'vitest'
import { LOOKS_PER_SECOND, MatchTracker } from '../src/main/games/tft/matchTracker.ts'
import type { OwnRow } from '../src/main/games/tft/playerList.ts'

const row = (health: number, fight?: OwnRow['fight']) => ({ health, fight, isDimmed: false })

/** What a letter in these tests stands for. Every letter is one look at the game. */
const LOOKS: Record<string, OwnRow | undefined> = {
  // The list is covered, or there is no match.
  ' ': undefined,
  // The player chooses an augment, for example.
  '~': { health: 0.5, isDimmed: true },
  // No fight, or the dots are off.
  '-': row(0.5),
  o: row(0.5, 'open'),
  // A fight against monsters.
  m: row(0.5, 'open'),
  W: row(0.5, 'won'),
  L: row(0.4, 'lost'),
  // The player is out.
  X: row(0, 'lost'),
  _: row(0),
}

const FIGHT = 'o-oo-oo-o-oo'
const PAUSE = '-'.repeat(40)

/** Plays a match, and returns what was found, at the numbers of the looks. */
function play(looks: string, isCutOff = false) {
  const tracker = new MatchTracker()
  const events = [...looks].flatMap((look, i) =>
    tracker.add(LOOKS[look], look === 'm', i / LOOKS_PER_SECOND),
  )
  if (isCutOff) events.push(...tracker.flush())
  return events.map(({ kind, start = 0, time }) => [
    kind,
    start * LOOKS_PER_SECOND,
    time * LOOKS_PER_SECOND,
  ])
}

describe('MatchTracker', () => {
  it('reports won and lost rounds from the first dots to the result', () => {
    const match = `${PAUSE}${FIGHT}WWWW${PAUSE}${FIGHT}LL${PAUSE}`
    expect(play(match)).toEqual([
      ['win', 40, 53],
      ['loss', 96, 109],
    ])
  })

  it('leaves out rounds against monsters', () => {
    expect(play(`m-mm-mm-m-mmWWWW${PAUSE}`)).toEqual([])
    // Something covers the round at the top for a moment.
    expect(play(`o-mm-mm-m-mmWWWW${PAUSE}`)).toEqual([])
  })

  it('waits for a result while the row moves to another place', () => {
    const match = `${FIGHT}${'-'.repeat(20)}LL${PAUSE}`
    expect(play(match)).toEqual([['loss', 0, 33]])
  })

  it('starts anew with the next match', () => {
    // The player gives up in the middle of a fight.
    const match = `${FIGHT}${' '.repeat(50)}${FIGHT}WW${PAUSE}`
    expect(play(match)).toEqual([['win', 62, 75]])
  })

  it('does not trust a single look', () => {
    expect(play(`${FIGHT}L${FIGHT}WW${PAUSE}`)).toEqual([['win', 0, 26]])
    // Something white in the dark passed for the dots of a fight.
    expect(play(`o${PAUSE}WW${PAUSE}`)).toEqual([])
    expect(play(`o${PAUSE}${FIGHT}WW${PAUSE}`)).toEqual([['win', 41, 54]])
  })

  it('waits until it is clear that the match goes on', () => {
    const tracker = new MatchTracker()
    const show = (looks: string) =>
      [...looks].flatMap((look) => tracker.add(LOOKS[look], false, time++ / LOOKS_PER_SECOND))
    let time = 0
    expect(show(`${FIGHT}WWWW`)).toEqual([])
    expect(tracker.undecidedSince).toBe(6.5)
    // Other things cover the list for a while, and then the player takes long to choose one.
    expect(show(' '.repeat(30))).toEqual([])
    expect(show('~'.repeat(90))).toEqual([])
    expect(show('---')).toMatchObject([{ kind: 'win', time: 6.5 }])
    expect(tracker.undecidedSince).toBeUndefined()
  })

  it('reports a victory when the list goes away after a won fight', () => {
    expect(play(`${FIGHT}WWWWWWW${' '.repeat(50)}`)).toEqual([['victory', 0, 18]])
    // This also works when the player leaves right after it.
    expect(play(`${FIGHT}WWWWWWW${' '.repeat(12)}`, true)).toEqual([['victory', 0, 18]])
    expect(play(`${FIGHT}WWW`, true)).toEqual([['win', 0, 13]])
  })

  it('reports when the player is knocked out', () => {
    // An animation covers everything, and then the match is over.
    expect(play(`${FIGHT}${' '.repeat(18)}X${' '.repeat(50)}`)).toEqual([['knockout', 0, 30]])
    // Others are still fighting, and the player goes on watching.
    expect(play(`${FIGHT}${'X'.repeat(30)}${'_'.repeat(60)}`)).toEqual([['knockout', 0, 22]])
  })
})
