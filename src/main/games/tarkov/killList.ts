/**
 * Reads when the kills were, from the list that Escape from Tarkov shows after a raid.
 *
 * Every row has the time of a kill, such as "00:08:27", in the same place and the same font
 * in every language. A row is 60 pixels tall, there is a thin line between two of them, and
 * the player can scroll. Some players leave the page right away, so one look has to be enough.
 */

import type { Screen } from './screen.ts'

/** Where the times are. */
const COLUMN = { left: 584, right: 696, top: 262, bottom: 862 }
/** The first digit begins here, halfway up. */
const START = 591
/** How much further to the right the digits are for every pixel up. */
const SLANT = 0.16
/** The height of a digit, with a pixel to spare above and below it. */
const HEIGHT = 21
/** Every pixel is divided into this many, because the digits don't begin at whole ones. */
const FINE = 2
/** Half of how wide the lines of a digit are. */
const LINE = 1
/** How much of the column is bright at most, even if it is full of times. */
const MAX_BRIGHT = 0.15
/** How much of a row may look different from the time that it is taken for. */
const MAX_MISFIT = 0.2

/**
 * The digits without their slant. Each has a width, and lines through points, which are
 * pairs of numbers from the upper left.
 */
const DIGITS: Array<[width: number, ...lines: number[][]]> = [
  [
    15.75,
    [4.5, 1.5, 11, 1.5, 13, 4, 13, 16, 11, 18, 4, 18, 2.5, 16, 2.5, 4, 4.5, 1.5],
    [3, 17, 12.5, 2.5],
  ],
  [9.25, [1.5, 4.5, 5, 1, 5, 18], [1.5, 18, 8, 18]],
  [14, [1.5, 2, 10, 1.5, 12.5, 4, 12, 8.5, 1, 16, 1, 18, 12.5, 18]],
  [14, [1, 1.5, 12.5, 1.5, 11.5, 2.5, 4.5, 9, 9.5, 9, 12, 11, 12, 16, 9.5, 18, 1, 18]],
  [14.75, [11.5, 18.5, 11.5, 1, 1, 13, 1, 14, 13.5, 14]],
  [14.75, [13, 1.5, 2.5, 1.5, 2.5, 9, 10.5, 9, 12.5, 11.5, 12.5, 16, 10, 18, 2, 18]],
  [
    15,
    [13, 2, 11.5, 1.5, 5, 1.5, 2.5, 4, 2.5, 16, 4.5, 18, 11, 18, 13.5, 16, 13.5, 11, 11, 9, 2.5, 9],
  ],
  [13, [1, 1.5, 12, 1.5, 11.5, 4.5, 5.5, 14.5, 5.5, 18.5]],
  [
    15.75,
    [5, 1.5, 11, 1.5, 13, 4, 13, 8, 10.5, 9.5, 13.5, 12, 13.5, 16, 11, 18, 4.5, 18, 2.5, 16],
    [2.5, 16, 2.5, 12, 5, 9.5, 2.5, 8, 2.5, 4, 5, 1.5],
    [5, 9.5, 11, 9.5],
  ],
  [15.25, [2, 18, 10.5, 18, 13, 16, 13, 4, 11, 1.5, 4.5, 1.5, 2, 4, 2, 9, 4.5, 11, 12.5, 11]],
]
const COLON: (typeof DIGITS)[number] = [4.5, [2, 8, 3, 8], [2, 18, 3, 18]]

/** A digit as a picture. */
interface Glyph {
  value: number
  /** Its width in fine pixels. */
  width: number
  /** Which fine pixels aren't dark, counted column by column, and how bright they are. */
  pixels: Uint16Array
  light: Float32Array
  /** The sum of the squares of that. */
  power: number
}

const GLYPHS = DIGITS.map((digit, value) => draw(digit, value))
const POINTS = [draw(COLON, 0)]
/** What each place of a time can be. No raid takes as long as two hours. */
const PLACES = [
  GLYPHS.slice(0, 1),
  GLYPHS.slice(0, 2),
  POINTS,
  GLYPHS.slice(0, 6),
  GLYPHS,
  POINTS,
  GLYPHS.slice(0, 6),
  GLYPHS,
]
/** How many seconds a digit in each place stands for. */
const SECONDS = [36_000, 3600, 0, 600, 60, 0, 10, 1]

/** The times of the kills that can be seen, in seconds, from top to bottom. */
export function readKillTimes(screen: Screen): number[] {
  return findRows(screen).flatMap((y) => {
    // A blurry row can look a pixel taller than it is.
    const rows = [y - 1, y, y + 1].map((top) => readTime(screen, top))
    const [best] = rows.sort((a, b) => a.misfit - b.misfit)
    return best.misfit <= MAX_MISFIT ? [best.time] : []
  })
}

/** The upper edges of everything that is as tall as a digit, on a page that is mostly black. */
function findRows(screen: Screen): number[] {
  const { left, right, top, bottom } = COLUMN
  const width = right - left
  const rows: number[] = []
  let total = 0
  let start: number | undefined
  for (let y = top; y <= bottom; y++) {
    let bright = 0
    for (let x = left; y < bottom && x < right; x++) if (screen.brightness(x, y) > 40) bright++
    total += bright
    if (total > MAX_BRIGHT * width * (bottom - top)) return []
    // Between two rows, there is a line across the whole page.
    const isText = bright >= 2 && bright < 0.9 * width
    if (isText) start ??= y
    else if (start !== undefined) {
      if (Math.abs(y - start + 2 - HEIGHT) <= 2) rows.push(start - 1)
      start = undefined
    }
  }
  return rows.filter((y) => y > top && y + HEIGHT < bottom)
}

interface Reading {
  time: number
  /** How much of the picture the time doesn't explain, from 0 to 1. */
  misfit: number
}

/** Finds the time that looks the most like a row. */
function readTime(screen: Screen, top: number): Reading {
  const picture = straighten(screen, top)
  const columns = picture.length / HEIGHT
  /** How much light there is to the left of each column. */
  const light = new Float32Array(columns + 1)
  for (let i = 0; i < picture.length; i++) light[Math.floor(i / HEIGHT) + 1] += picture[i] ** 2
  for (let i = 1; i <= columns; i++) light[i] += light[i - 1]

  const limit = MAX_MISFIT * light[columns]
  // The best reading so far for each column where the next digit could begin.
  let readings = new Map<number, Reading>()
  const first = Math.round((START - COLUMN.left) * FINE)
  for (let i = first - 4; i <= first + 4; i++) readings.set(i, { time: 0, misfit: light[i] })
  for (const [place, glyphs] of PLACES.entries()) {
    const next = new Map<number, Reading>()
    for (const [start, { time, misfit }] of readings) {
      for (const { value, width, pixels, light: glyph, power } of glyphs) {
        if (start + width >= columns) continue
        let common = 0
        for (let i = 0; i < pixels.length; i++) {
          common += glyph[i] * picture[start * HEIGHT + pixels[i]]
        }
        const difference = light[start + width] - light[start] - 2 * common + power
        const reading = { time: time + value * SECONDS[place], misfit: misfit + difference }
        if (reading.misfit > limit) continue
        for (const end of [start + width - 1, start + width, start + width + 1]) {
          if (reading.misfit < (next.get(end)?.misfit ?? Number.POSITIVE_INFINITY)) {
            next.set(end, reading)
          }
        }
      }
    }
    readings = next
  }
  let best: Reading = { time: 0, misfit: Number.POSITIVE_INFINITY }
  for (const [end, { time, misfit }] of readings) {
    const total = (misfit + light[columns] - light[end]) / light[columns]
    if (total < best.misfit) best = { time, misfit: total }
  }
  return best
}

/** The picture of a row without the slant, column by column, from 0 for dark to about 1. */
function straighten(screen: Screen, top: number): Float32Array {
  const columns = (COLUMN.right - COLUMN.left) * FINE
  const picture = new Float32Array(columns * HEIGHT)
  for (let column = 0; column < columns; column++) {
    for (let row = 0; row < HEIGHT; row++) {
      const x = COLUMN.left + column / FINE + SLANT * (HEIGHT / 2 - row)
      const left = Math.floor(x)
      const share = x - left
      const y = top + row
      picture[column * HEIGHT + row] =
        (1 - share) * screen.brightness(left, y) + share * screen.brightness(left + 1, y)
    }
  }
  const sorted = picture.toSorted()
  const dark = sorted[Math.floor(0.5 * sorted.length)]
  const bright = Math.max(1, sorted[Math.floor(0.97 * sorted.length)] - dark)
  return picture.map((value) => Math.min(1.3, Math.max(0, (value - dark) / bright)))
}

function draw([width, ...lines]: (typeof DIGITS)[number], value: number): Glyph {
  const columns = Math.round(width * FINE)
  const pixels: number[] = []
  const light: number[] = []
  for (let i = 0; i < columns * HEIGHT; i++) {
    const [x, y] = [Math.floor(i / HEIGHT) / FINE, i % HEIGHT]
    const distance = Math.min(...lines.map((line) => distanceTo(line, x, y)))
    if (distance >= LINE + 0.5) continue
    pixels.push(i)
    light.push(Math.min(1, LINE + 0.5 - distance))
  }
  const power = light.reduce((sum, value) => sum + value ** 2, 0)
  return {
    value,
    width: columns,
    pixels: Uint16Array.from(pixels),
    light: Float32Array.from(light),
    power,
  }
}

/** How far a point is from the closest part of a line through several others. */
function distanceTo(line: number[], x: number, y: number): number {
  let closest = Number.POSITIVE_INFINITY
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [fromX, fromY, toX, toY] = line.slice(i, i + 4)
    const [dx, dy] = [toX - fromX, toY - fromY]
    const along = ((x - fromX) * dx + (y - fromY) * dy) / (dx ** 2 + dy ** 2)
    const share = Math.min(1, Math.max(0, along))
    closest = Math.min(closest, Math.hypot(x - fromX - share * dx, y - fromY - share * dy))
  }
  return closest
}
