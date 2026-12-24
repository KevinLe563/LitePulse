import type { RgbImage } from '../../src/main/games/detector.ts'
import { Canvas, type Rgb } from './canvas.ts'

/** What Escape from Tarkov can show. */
export type RaidPage =
  | { shows: 'game' | 'black' | 'countdown' | 'survived' | 'dead' }
  | { shows: 'loading'; text: string; percent?: number; isFrozen?: boolean }
  /** When the kills were, such as "00:08:27". */
  | { shows: 'kills'; times: string[] }

/** The part of a widescreen that LitePulse looks at in Escape from Tarkov. */
const LEFT = 582
const TOP = 252
const WIDTH = 522
const HEIGHT = 612

const LIGHT: Rgb = [196, 200, 180]
const RED: Rgb = [190, 0, 12]
const GREEN: Rgb = [135, 215, 12]

/** The lines of each digit, as points from the upper left, and how wide it is. */
const DIGITS: Record<string, [width: number, ...lines: number[][]]> = {
  0: [15.75, [5, 1, 11, 1, 13, 4, 13, 16, 11, 18, 5, 18, 3, 16, 3, 4, 5, 1], [3, 17, 12, 3]],
  1: [9.25, [1, 5, 5, 1, 5, 18], [1, 18, 8, 18]],
  2: [14, [2, 2, 10, 1, 12, 4, 12, 8, 1, 16, 1, 18, 12, 18]],
  3: [14, [1, 1, 12, 1, 12, 2, 5, 9, 9, 9, 12, 11, 12, 16, 10, 18, 1, 18]],
  4: [14.75, [12, 18, 12, 1, 1, 13, 1, 14, 14, 14]],
  5: [14.75, [13, 1, 3, 1, 3, 9, 10, 9, 12, 11, 12, 16, 10, 18, 2, 18]],
  6: [15, [13, 2, 11, 1, 5, 1, 3, 4, 3, 16, 5, 18, 11, 18, 13, 16, 13, 11, 11, 9, 3, 9]],
  7: [13, [1, 1, 12, 1, 12, 4, 6, 14, 6, 18]],
  8: [
    15.25,
    [4, 9, 2, 7, 2, 3, 4, 1, 11, 1, 13, 3, 13, 7, 11, 9, 4, 9, 2, 12, 2, 16, 4, 18, 11, 18],
    [11, 18, 13, 16, 13, 12, 11, 9],
  ],
  9: [15.25, [2, 18, 10, 18, 13, 16, 13, 4, 11, 1, 5, 1, 2, 4, 2, 9, 5, 11, 12, 11]],
  ':': [4.5, [2, 8, 3, 8], [2, 18, 3, 18]],
}

/**
 * Draws the middle of the screen the way the recorder hands it to the detector. Drawn from
 * scratch, so the tests need no game footage.
 * @param time In seconds, for what moves.
 */
export function drawRaid(page: RaidPage, time: number): RgbImage {
  const isMoving = page.shows === 'loading' && !page.isFrozen
  if (isMoving) return drawPage(page, time)
  const key = JSON.stringify(page)
  const picture = drawn.get(key) ?? drawPage(page, 0)
  drawn.set(key, picture)
  return picture
}

const drawn = new Map<string, RgbImage>()

function drawPage(page: RaidPage, time: number): RgbImage {
  if (page.shows === 'game') return drawScene(time, 90)
  const canvas = page.shows === 'loading' ? drawScene(time, 20) : emptyPage()
  switch (page.shows) {
    case 'loading':
      drawLoading(canvas, page.text, page.percent)
      break
    case 'countdown':
      canvas.fill(846 - LEFT, 579 - TOP, 228, 34, RED)
      break
    case 'survived':
    case 'dead':
      canvas.fill(766 - LEFT, 640 - TOP, 231, 51, page.shows === 'dead' ? RED : GREEN)
      break
    case 'kills':
      for (const [row, text] of page.times.entries()) {
        drawTime(canvas, text, 268 + 60 * row)
        // Who it was.
        for (let x = 730; x < 1000; x += 8)
          canvas.fill(x - LEFT, 270 + 60 * row - TOP, 3, 16, LIGHT)
        canvas.fill(0, 308 + 60 * row - TOP, WIDTH, 1, [60, 60, 60])
      }
  }
  return canvas
}

const emptyPage = () => new Canvas(WIDTH, HEIGHT, [0, 0, 0])

/** Something soft that moves to the side. */
function drawScene(time: number, brightness: number): Canvas {
  const canvas = emptyPage()
  for (let x = 0; x < WIDTH; x += 6) {
    const light = Math.round(brightness * (1 + Math.sin(x / 40 + 3 * time) / 2))
    canvas.fill(x, 0, 6, HEIGHT, [light, light, light])
  }
  return canvas
}

/** Strokes stand in for the letters, in different places for each text. */
function drawLoading(canvas: Canvas, text: string, percent?: number): void {
  for (const [i, letter] of [...text].entries()) {
    const code = letter.charCodeAt(0)
    const x = 724 + 12 * i - LEFT
    canvas.fill(x + (code % 8), 811 - TOP, 2, 12, LIGHT)
    canvas.fill(x, 811 + (code % 5) * 2 - TOP, 9, 1, LIGHT)
  }
  if (percent !== undefined) {
    // Only a number with three digits is this wide.
    const strokes = percent === 100 ? 9 : 6
    for (let i = 0; i < strokes; i++) canvas.fill(724 + 4 * i - LEFT, 828 - TOP, 2, 11, LIGHT)
  }
  canvas.fill(724 - LEFT, 845 - TOP, WIDTH, 1, LIGHT)
  canvas.fill(724 - LEFT, 846 - TOP, WIDTH, 10, [0, 0, 0])
  canvas.fill(726 - LEFT, 848 - TOP, 200, 6, LIGHT)
  canvas.fill(724 - LEFT, 856 - TOP, WIDTH, 1, LIGHT)
}

/** The digits lean to the right. */
function drawTime(canvas: Canvas, text: string, y: number): void {
  let left = 591 - LEFT
  for (const letter of text) {
    const [width, ...lines] = DIGITS[letter]
    for (let row = 0; row < 21; row++) {
      for (let column = -4; column < width + 4; column++) {
        const x = column - 0.16 * (10.5 - row)
        const distance = Math.min(...lines.map((line) => distanceTo(line, x - (left % 1), row)))
        const strength = Math.min(1, Math.max(0, 1.5 - distance))
        canvas.blend(Math.floor(left) + column, y + row - TOP, LIGHT, strength)
      }
    }
    left += width
  }
}

function distanceTo(line: number[], x: number, y: number): number {
  let closest = Number.POSITIVE_INFINITY
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [fromX, fromY, toX, toY] = line.slice(i, i + 4)
    // Close enough, in steps of a quarter of a pixel.
    const steps = 4 * Math.ceil(Math.hypot(toX - fromX, toY - fromY))
    for (let step = 0; step <= steps; step++) {
      const at = step / steps
      const [lineX, lineY] = [fromX + at * (toX - fromX), fromY + at * (toY - fromY)]
      closest = Math.min(closest, Math.hypot(x - lineX, y - lineY))
    }
  }
  return closest
}
