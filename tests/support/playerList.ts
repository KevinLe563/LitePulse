import type { RgbImage } from '../../src/main/games/detector.ts'
import { Canvas, type Rgb } from './canvas.ts'

export interface ListScene {
  /** The player's place in the list, from 1 to 8. Without it, there is no list. */
  place?: number
  /** In percent. */
  health?: number
  /** Whether golden flames surround the player's portrait, like on a winning streak. */
  hasFlames?: boolean
  /** What is below the player's row. */
  sign?: 'dots' | 'tick' | 'cross'
  /** Which round of a stage it is, from 1 to 7. */
  round?: number
  /** The first stage only has four rounds. */
  isFirstStage?: boolean
  background?: Rgb
  /** How bright all of this is, from 0 to 1. Other things on top of it make it darker. */
  brightness?: number
}

/** The part of a widescreen that LitePulse looks at in Teamfight Tactics. */
const WIDTH = 1084
const HEIGHT = 890
/** The middle of the screen. */
const MIDDLE = 124

const SKY: Rgb = [188, 160, 190]
const DARK: Rgb = [16, 20, 26]
const GOLD: Rgb = [150, 122, 62]
const YELLOW: Rgb = [232, 186, 50]
const FLAMES: Rgb = [252, 214, 84]
const GLOW: Rgb = [255, 244, 196]
const RED: Rgb = [226, 58, 52]
const TEAL: Rgb = [30, 200, 170]
const WHITE: Rgb = [236, 240, 240]
const FACE: Rgb = [214, 150, 120]
const GREY: Rgb = [120, 120, 120]

/**
 * Draws the part of the screen with the players and the rounds, the way the recorder hands it
 * to the detector. Drawn from scratch, so the tests need no game footage.
 */
export function drawPlayerList(scene: ListScene): RgbImage {
  const { place, background = SKY, brightness = 1 } = scene
  const canvas = new Canvas(WIDTH, HEIGHT, background)
  drawRounds(canvas, scene)
  if (place) canvas.fill(WIDTH - 40, 60, 40, HEIGHT - 60, DARK)
  for (let row = 1; place && row <= 8; row++) {
    const y = 120 + 80 * row
    if (row === place) drawOwnRow(canvas, y, scene)
    else drawOtherRow(canvas, WIDTH - 47, y, 100 - 12 * row)
  }
  if (brightness < 1) canvas.fill(0, 0, WIDTH, HEIGHT, [0, 0, 0], 1 - brightness)
  return canvas
}

function drawOwnRow(canvas: Canvas, y: number, scene: ListScene): void {
  const { health = 100, sign, hasFlames } = scene
  // The number 100 is wider than the others, and makes the whole row wider.
  const isWide = health === 100
  const x = WIDTH - (isWide ? 55 : 52)
  const stretch = isWide ? 1.09 : 1
  if (sign) drawTab(canvas, WIDTH - (isWide ? 124 : 117), y + 28, sign)
  canvas.fill(x - 112, y - 18, 80, 36, GOLD)
  canvas.fill(x - 110, y - 16, 78, 32, DARK)
  drawNumber(canvas, x - 80, y)
  drawCircle(canvas, x, y, 43, DARK, stretch)
  drawArc(canvas, x, y, [40, 42], GOLD, 100, stretch)
  drawArc(canvas, x, y, [33, 37], YELLOW, health, stretch)
  if (hasFlames) drawFlames(canvas, x, y, stretch)
  drawCircle(canvas, x, y, 28, health > 0 ? FACE : GREY, stretch)
}

function drawOtherRow(canvas: Canvas, x: number, y: number, health: number): void {
  canvas.fill(x - 190, y - 15, 130, 30, DARK)
  canvas.fill(x - 170, y - 4, 90, 8, WHITE)
  canvas.fill(x - 56, y - 12, 30, 24, GOLD)
  canvas.fill(x - 55, y - 11, 28, 22, DARK)
  drawNumber(canvas, x - 48, y)
  drawCircle(canvas, x, y, 31, DARK)
  drawArc(canvas, x, y, [29, 30], GOLD, 100)
  drawArc(canvas, x, y, [24, 27], RED, health)
  drawCircle(canvas, x, y, 22, FACE)
}

/** The tab below a row, whose left edge is slanted. */
function drawTab(canvas: Canvas, x: number, y: number, sign: ListScene['sign']): void {
  for (let line = 0; line < 13; line++) canvas.fill(x + line, y + line, 60 - line, 1, DARK)
  if (sign === 'dots') for (const i of [0, 1, 2]) canvas.fill(x + 13 + 5 * i, y + 4, 3, 3, WHITE)
  for (let i = 0; i < 9; i++) {
    if (sign === 'cross') {
      canvas.fill(x + 13 + i, y + 2 + i, 2, 1, RED)
      canvas.fill(x + 21 - i, y + 2 + i, 2, 1, RED)
    }
    if (sign === 'tick') canvas.fill(x + 13 + i, y + (i < 3 ? 6 + i : 11 - i), 2, 3, TEAL)
  }
}

/** Part of a ring, which begins at the lower left and goes counterclockwise. */
function drawArc(
  canvas: Canvas,
  x: number,
  y: number,
  [from, to]: [number, number],
  colour: Rgb,
  percent: number,
  stretch = 1,
): void {
  eachPixel(to, stretch, (dx, dy, distance) => {
    const angle = (Math.atan2(dy, dx / stretch) * 180) / Math.PI
    const isFull = 165 - angle <= 3.3 * percent && Math.abs(angle) <= 165
    if (distance >= from - 0.5 && isFull) canvas.blend(x + dx, y + dy, colour, 1)
  })
}

function drawCircle(
  canvas: Canvas,
  x: number,
  y: number,
  radius: number,
  colour: Rgb,
  stretch = 1,
): void {
  eachPixel(radius, stretch, (dx, dy) => canvas.blend(x + dx, y + dy, colour, 1))
}

function eachPixel(
  radius: number,
  stretch: number,
  draw: (dx: number, dy: number, distance: number) => void,
): void {
  const width = Math.ceil(radius * stretch)
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -width; dx <= width; dx++) {
      const distance = Math.hypot(dx / stretch, dy)
      if (distance <= radius + 0.5) draw(dx, dy, distance)
    }
  }
}

/** Uneven flames, which cover much of the ring and the golden line around it. */
function drawFlames(canvas: Canvas, x: number, y: number, stretch: number): void {
  eachPixel(47, stretch, (dx, dy, distance) => {
    const angle = Math.atan2(dy, dx / stretch)
    if (distance < 36 + 3 * Math.sin(9 * angle)) return
    const isBright = distance > 43 + 3 * Math.sin(5 * angle)
    canvas.blend(x + dx, y + dy, isBright ? GLOW : FLAMES, 1)
  })
}

/** White strokes that stand in for digits. */
function drawNumber(canvas: Canvas, x: number, y: number): void {
  for (const dx of [0, 10]) canvas.fill(x + dx, y - 7, 4, 14, WHITE)
}

/** One icon for each round of the stage: won ones, the current one, and the ones to come. */
function drawRounds(canvas: Canvas, { round = 1, isFirstStage = false }: ListScene): void {
  const count = isFirstStage ? 4 : 7
  for (let i = 1; i <= count; i++) {
    const x = Math.round(MIDDLE + 37 * (i - (count + 1) / 2))
    drawCircle(canvas, x, 17, 11, DARK)
    drawCircle(canvas, x, 17, 7, i === round ? YELLOW : i < round ? TEAL : GREY)
  }
}
