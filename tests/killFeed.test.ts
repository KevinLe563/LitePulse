import { describe, expect, it } from 'vitest'
import { findRows } from '../src/main/games/valorant/killFeed.ts'
import { drawFeed, type FeedRow, type FeedScene } from './support/feed.ts'

const KILL: FeedRow = { killer: 'me', victim: 'enemy' }
const DEATH: FeedRow = { killer: 'enemy', victim: 'me' }
const ASSIST: FeedRow = { killer: 'teammate', victim: 'enemy', assistedByMe: true }

/** What the player did in the rows of a feed. */
const ownIn = (scene: FeedScene) => findRows(drawFeed(scene)).flatMap(({ own }) => own ?? [])
const kindsIn = (scene: FeedScene) => ownIn(scene).map((own) => own.kind)

describe('findRows', () => {
  it("finds the player's kills, deaths and assists", () => {
    expect(kindsIn({ rows: [KILL, DEATH, ASSIST] })).toEqual(['kill', 'death', 'assist'])
  })

  it("tells other players' rows from the player's", () => {
    const rows: FeedRow[] = [
      { killer: 'teammate', victim: 'enemy' },
      { killer: 'enemy', victim: 'teammate', headshot: true },
      // Everyone but the player is an enemy in deathmatch.
      { killer: 'enemy', victim: 'enemy' },
    ]
    expect(kindsIn({ rows })).toEqual([])
    expect(kindsIn({ rows: [...rows, KILL] })).toEqual(['kill'])
    // They still take up a place in the feed.
    const found = findRows(drawFeed({ rows: [...rows, KILL] }))
    expect(found.map((row) => row.y)).toEqual([37, 76, 154])
    expect(found.map((row) => row.isByTeam)).toEqual([true, false, true])
  })

  it.each([1, 4 / 3])('tells headshots from other kills, with a stretch of %f', (stretch) => {
    const kills = ownIn({ rows: [{ ...KILL, headshot: true }, KILL], stretch })
    expect(kills.map((kill) => kill.headshot)).toEqual([true, false])
  })

  it('finds a kill when hair covers the yellow behind the portrait', () => {
    expect(kindsIn({ rows: [{ ...KILL, hairCoversFrame: true }] })).toEqual(['kill'])
  })

  it.each([
    ['sand', [204, 190, 150]],
    ['a sunlit wall', [236, 214, 160]],
    ['snow', [236, 240, 244]],
    ['darkness', [12, 14, 18]],
    ['grass', [96, 140, 60]],
  ] as const)('is not confused by %s behind the feed', (_, [r, g, b]) => {
    const background: [number, number, number] = [r, g, b]
    const others: FeedRow[] = [
      { killer: 'teammate', victim: 'enemy' },
      { killer: 'enemy', victim: 'teammate' },
    ]
    expect(kindsIn({ background, rows: others })).toEqual([])
    expect(kindsIn({ background, rows: [KILL, DEATH, ASSIST] })).toEqual([
      'kill',
      'death',
      'assist',
    ])
  })

  it('works with short and long names', () => {
    for (const names of [
      [30, 200],
      [240, 30],
    ] as const) {
      expect(
        kindsIn({ rows: [KILL, DEATH].map((row) => ({ ...row, names: [...names] })) }),
      ).toEqual(['kill', 'death'])
    }
  })

  it('works on a stretched 4:3 resolution', () => {
    const rows = [KILL, DEATH, ASSIST]
    expect(kindsIn({ rows, stretch: 4 / 3 })).toEqual(['kill', 'death', 'assist'])
  })

  it.each([28, 60, 90, 130])('finds a row under graphs, with a name of %i pixels', (name) => {
    const fourth = (row: FeedRow): FeedScene => {
      return { rows: [KILL, DEATH, KILL, { ...row, names: [110, name] }], hasGraphs: true }
    }
    expect(kindsIn(fourth(KILL))).toEqual(['kill', 'death', 'kill', 'kill'])
    expect(findRows(drawFeed(fourth(DEATH)))).toHaveLength(4)
  })

  it('finds the row of a death while the edge of the screen is red', () => {
    const scene: FeedScene = { rows: [KILL, DEATH], isEdgeRed: true }
    // The frame looks orange then.
    expect(kindsIn(scene)).toEqual(['kill'])
    expect(findRows(drawFeed(scene))).toHaveLength(2)
  })

  it('finds nothing without a feed', () => {
    expect(kindsIn({ rows: [] })).toEqual([])
  })
})
