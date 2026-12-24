import { describe, expect, it } from 'vitest'
import { findOwnRow } from '../src/main/games/tft/playerList.ts'
import { isMonsterRound } from '../src/main/games/tft/rounds.ts'
import type { Rgb } from './support/canvas.ts'
import { drawPlayerList } from './support/playerList.ts'

const BACKGROUNDS: Array<[string, Rgb]> = [
  ['a bright sky', [236, 214, 220]],
  ['sand', [204, 180, 120]],
  ['a forest', [58, 72, 40]],
  ['darkness', [14, 18, 22]],
]

describe('findOwnRow', () => {
  it.each([1, 2, 5, 8])("finds the player's row at place %i", (place) => {
    const row = findOwnRow(drawPlayerList({ place, health: 60, sign: 'dots' }))
    expect(row?.fight).toBe('open')
    expect(row?.health).toBeCloseTo(0.6, 1)
  })

  it.each(BACKGROUNDS)('tells how a fight goes in front of %s', (_, background) => {
    const fightWith = (sign?: 'dots' | 'tick' | 'cross') =>
      findOwnRow(drawPlayerList({ place: 3, health: 35, sign, background }))?.fight
    expect(fightWith('dots')).toBe('open')
    expect(fightWith('tick')).toBe('won')
    expect(fightWith('cross')).toBe('lost')
    expect(fightWith()).toBeUndefined()
  })

  it('finds the row at 100 health, which makes it wider', () => {
    const scene = { place: 1, health: 100 }
    const rowWith = (sign: 'dots' | 'tick' | 'cross') =>
      findOwnRow(drawPlayerList({ ...scene, sign }))
    expect(rowWith('dots')).toEqual({ health: 1, fight: 'open', isDimmed: false })
    expect(rowWith('tick')?.fight).toBe('won')
    expect(rowWith('cross')?.fight).toBe('lost')
  })

  it.each([20, 60, 100])('sees through the flames of a winning streak at %i health', (health) => {
    const fightWith = (sign?: 'dots' | 'tick' | 'cross') =>
      findOwnRow(drawPlayerList({ place: 2, health, sign, hasFlames: true }))?.fight
    expect(fightWith('dots')).toBe('open')
    expect(fightWith('tick')).toBe('won')
    expect(fightWith('cross')).toBe('lost')
  })

  it.each([20, 60, 100])('notices at %i health that something is on top of the game', (health) => {
    const row = findOwnRow(drawPlayerList({ place: 2, health, brightness: 0.45 }))
    expect(row?.isDimmed).toBe(true)
  })

  it('knows when the player is knocked out', () => {
    const scene = { place: 4, sign: 'cross' } as const
    expect(findOwnRow(drawPlayerList({ ...scene, health: 0 }))?.health).toBe(0)
    expect(findOwnRow(drawPlayerList({ ...scene, health: 3 }))?.health).toBeGreaterThan(0)
  })

  it.each(BACKGROUNDS)('finds nothing without the list in front of %s', (_, background) => {
    expect(findOwnRow(drawPlayerList({ background }))).toBeUndefined()
  })
})

describe('isMonsterRound', () => {
  const MIDDLE = 124

  it('is the last round of a stage', () => {
    const isMonsters = (round: number) => isMonsterRound(drawPlayerList({ round }), MIDDLE)
    expect([1, 2, 3, 4, 5, 6, 7].filter(isMonsters)).toEqual([7])
  })

  it('is every round of the first stage', () => {
    const isMonsters = (round: number) =>
      isMonsterRound(drawPlayerList({ round, isFirstStage: true }), MIDDLE)
    expect([1, 2, 3, 4].filter(isMonsters)).toEqual([1, 2, 3, 4])
  })
})
