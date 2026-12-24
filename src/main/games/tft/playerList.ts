/**
 * Finds the player's own row in the list of players on the right of Teamfight Tactics.
 *
 * Every row has a round portrait with a ring around it, which shows the health. The ring of
 * the player is bigger than the others, yellow, and has a thin golden line around it. While
 * the player's units fight, a small dark tab below the row shows three blinking dots. Then it
 * shows a teal tick or a red cross until the round is over. That is the same in every language.
 *
 * All sizes are in pixels, for a picture that is 1080 pixels tall.
 */

import type { RgbImage } from '../detector.ts'

export interface OwnRow {
  /** From 0 to 1. At 0, the player is knocked out. */
  health: number
  /** How the fight is going. Left out between two fights, and when the dots are off. */
  fight?: 'open' | 'won' | 'lost'
  /** Whether the game is darker, because there is something else on top of it. */
  isDimmed: boolean
}

/** The first portrait is further down than this. */
const FIRST = 100
/** Room for the ring around the last one. */
const MARGIN = 43
/** How many points of the ring are looked at. */
const POINTS = 66
/** How much of the ring has to be yellow and dark in the right places. */
const MIN_FIT = 0.6

/** How bright the game is behind the things that it shows on top of itself. */
const DIMMED = 0.45

type Shape = ReturnType<typeof makeShape>
type Row = { shape: Shape; y: number; health: number }

const SHAPES = [
  makeShape({ portrait: 52, tabs: [117] }),
  makeShape({ portrait: 51, tabs: [117] }),
  // The number 100 needs more room, and the game makes the ring wider along with it. But
  // with flames around it, any row can look like that.
  makeShape({ portrait: 55, tabs: [124, 117], stretch: 1.09 }),
]
/** How far the middles of the dots are from the left edge of the tab. */
const DOTS = [14, 19, 24]

export function findOwnRow(image: RgbImage): OwnRow | undefined {
  const row = findRow(image, 1)
  if (row) return { health: row.health, fight: readTabs(image, row), isDimmed: false }
  const dimmed = findRow(image, DIMMED)
  return dimmed && { health: dimmed.health, isDimmed: true }
}

/** @param light How bright the game is, from 0 to 1. */
function findRow(image: RgbImage, light: number): Row | undefined {
  let best: Row | undefined
  let bestFit = 0
  for (const shape of SHAPES) {
    for (let y = FIRST; y < image.height - MARGIN; y++) {
      const ring = readRing(image, shape, y, light)
      if (!ring) continue
      // With hardly any yellow, it may just be a dark place. And only the golden flames
      // around a player on a winning streak make the ring hard to see.
      const isEmpty = ring.health < 0.08
      if (isEmpty && ring.fit < 0.9) continue
      const line = readLine(image, shape, y, light, isEmpty ? 0.7 : ring.fit < 0.8 ? 0.9 : 0.5)
      if (!line) continue
      const fit = ring.fit + ring.contrast + line / 2
      if (fit <= bestFit) continue
      best = { shape, y, health: ring.health }
      bestFit = fit
    }
  }
  return best
}

/** The ring is yellow up to some point, and dark after it. */
function readRing({ width, data }: RgbImage, shape: Shape, y: number, light: number) {
  const { portrait, ring, edges } = shape
  const middle = y * width + width - portrait
  let yellow = 0
  let dark = 0
  let contrast = 0
  /** How many more yellow than dark points there are up to the best place for the end. */
  let lead = 0
  let end = 0
  for (let point = 0; point < POINTS; point++) {
    const i = 3 * (middle + ring.y[point] * width + ring.x[point])
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]]
    if (r > 160 * light && r >= g && g > 0.6 * r && b < 0.66 * r) {
      // Other things that are yellow have no dark edge around the portrait.
      const [inner, outer] = edges
      const difference =
        r -
        Math.min(
          brightness(data, middle + inner.y[point] * width + inner.x[point]),
          brightness(data, middle + outer.y[point] * width + outer.x[point]),
        )
      if (difference > 60 * light) yellow++
      contrast += difference / r
    } else if (Math.max(r, g, b) < 75 * light) dark++
    if (point - yellow - dark > (1 - MIN_FIT) * POINTS) return undefined
    // If it doesn't begin yellow, it is all dark.
    if (point === 1 && yellow === 0) lead = POINTS
    if (yellow - dark <= lead) continue
    lead = yellow - dark
    end = point + 1
  }
  const fit = (dark + (end && lead)) / POINTS
  if (fit < MIN_FIT) return undefined
  return { health: end / POINTS, fit, contrast: contrast / POINTS }
}

/** How much of the golden line there is, or 0 if that is less than the minimum. */
function readLine(
  { width, data }: RgbImage,
  { portrait, lines }: Shape,
  y: number,
  light: number,
  minimum: number,
): number {
  const middle = y * width + width - portrait
  let missing = 0
  for (let point = 0; point < POINTS; point++) {
    let isGolden = false
    for (const line of lines) {
      const i = 3 * (middle + line.y[point] * width + line.x[point])
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]]
      if (r > 70 * light && r - b > 9 * light && g >= b) isGolden = true
    }
    if (!isGolden && ++missing > (1 - minimum) * POINTS) return 0
  }
  return 1 - missing / POINTS
}

/** @param pixel Its number, from the upper left. */
function brightness(data: Uint8Array, pixel: number): number {
  return Math.max(data[3 * pixel], data[3 * pixel + 1], data[3 * pixel + 2])
}

function readTabs(image: RgbImage, { shape, y }: Row): OwnRow['fight'] {
  return shape.tabs.map((tab) => readTab(image, tab, y)).find((fight) => fight)
}

function readTab(image: RgbImage, tab: number, y: number): OwnRow['fight'] {
  const { width, data } = image
  let size = 0
  let dark = 0
  let teal = 0
  let red = 0
  for (let line = 1; line <= 13; line++) {
    // Its left and right edges are slanted.
    const start = (y + 28 + line) * width - tab
    const from = 3 * (start + Math.round(0.9 * line))
    const to = 3 * (start + 25 + Math.round(1.05 * line))
    for (let i = from; i < to; i += 3) {
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]]
      size++
      if (r < 62 && g < 62 && b < 62) dark++
      else if (g > 100 && g - r > 35 && b - r > 20) teal++
      else if (r > 100 && r - g > 40 && r - b > 28) red++
    }
  }
  if (dark < 0.65 * size) return undefined
  if (teal >= 12 && red < 4) return 'won'
  if (red >= 12 && teal < 4) return 'lost'
  // The flames make it hard to tell where the row is exactly.
  const lines = [29, 30, 31, 32, 33, 34, 35, 36]
  return lines.some((line) => hasDots(image, tab, y + line)) ? 'open' : undefined
}

/** The dots light up one after the other, so two of the three are enough. */
function hasDots({ width, data }: RgbImage, tab: number, y: number): boolean {
  const brightness = (x: number) => {
    const i = 3 * ((y + 1) * width - tab + x)
    return Math.min(data[i], data[i + 1], data[i + 2])
  }
  const isDot = (x: number) => {
    const left = Math.min(brightness(x - 2), brightness(x - 3))
    const right = Math.min(brightness(x + 2), brightness(x + 3))
    return brightness(x) - Math.max(left, right) > 30
  }
  return DOTS.filter(isDot).length >= 2
}

interface ShapeOptions {
  /** How far the middle of the portrait is from the right edge. */
  portrait: number
  /** How far the left edge of the tab can be from the right edge. */
  tabs: number[]
  /** Width compared to normal. */
  stretch?: number
}

function makeShape({ portrait, tabs, stretch = 1 }: ShapeOptions) {
  return {
    portrait,
    tabs,
    ring: circle(35, stretch),
    edges: [circle(30, stretch), circle(31, stretch)],
    lines: [circle(40, stretch), circle(41, stretch), circle(42, stretch)],
  }
}

/**
 * Points around the middle of a portrait, from the lower left counterclockwise to the upper
 * left. That is the way the ring fills up. The row itself covers the rest of it.
 */
function circle(radius: number, stretch: number): { x: number[]; y: number[] } {
  const angles = Array.from({ length: POINTS }, (_, i) => 165 - (330 * (i + 0.5)) / POINTS)
  const radians = angles.map((angle) => (angle * Math.PI) / 180)
  return {
    x: radians.map((angle) => Math.round(radius * stretch * Math.cos(angle))),
    y: radians.map((angle) => Math.round(radius * Math.sin(angle))),
  }
}
