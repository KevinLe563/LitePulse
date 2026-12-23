import type { RgbImage } from '../../src/main/games/valorant/killFeed.ts'

type Rgb = [red: number, green: number, blue: number]

/** One row of a drawn kill feed. */
export interface FeedRow {
  killer: 'me' | 'teammate' | 'enemy'
  victim: 'me' | 'teammate' | 'enemy'
  headshot?: boolean
  assistedByMe?: boolean
  /** Length of the killer's and the victim's name, in pixels. */
  names?: [killer: number, victim: number]
  /** Hair that covers the yellow behind the player's portrait, up to the frame. */
  hairCoversFrame?: boolean
}

export interface FeedScene {
  rows: FeedRow[]
  background?: Rgb
  /** How far the rows have slid up towards the place of the row before them. */
  slide?: number
  /** Width compared to normal, such as 4 / 3 for a stretched resolution. */
  stretch?: number
}

export const FEED_WIDTH = 960
export const FEED_HEIGHT = 360

const FIRST_ROW = 37
const ROW_PITCH = 39
const ROW_HEIGHT = 34
const PORTRAIT_WIDTH = 60
const RIGHT_EDGE = 930

const TEAL: Rgb = [104, 193, 170]
const RED: Rgb = [240, 90, 86]
const YELLOW: Rgb = [232, 238, 118]
const WHITE: Rgb = [250, 252, 250]
const SKIN: Rgb = [166, 116, 92]
const HAIR: Rgb = [38, 34, 48]
const CONCRETE: Rgb = [92, 96, 104]

/**
 * Draws the part of the screen with VALORANT's kill feed, the way the recorder
 * hands it to the detector. Drawn from scratch, so the tests need no game footage.
 */
export function drawFeed(scene: FeedScene): RgbImage {
  const canvas = new Canvas(FEED_WIDTH, FEED_HEIGHT, scene.background ?? CONCRETE, scene.stretch)
  scene.rows.forEach((row, index) => {
    drawRow(canvas, row, Math.round(FIRST_ROW + index * ROW_PITCH - (scene.slide ?? 0)))
  })
  return canvas
}

function drawRow(canvas: Canvas, row: FeedRow, top: number): void {
  const [killerName, victimName] = row.names ?? [90, 80]
  const bottom = top + ROW_HEIGHT
  const arrow = RIGHT_EDGE - PORTRAIT_WIDTH - victimName - 24
  const iconsWidth = 95 + (row.headshot ? 40 : 0)
  const left = arrow - iconsWidth - killerName - 50 - PORTRAIT_WIDTH
  const killerColour = row.killer === 'enemy' ? RED : TEAL
  const victimColour = row.victim === 'enemy' ? RED : TEAL

  // Both halves are solid at the arrow or the portrait and let the game show through elsewhere.
  for (let y = top; y < bottom; y++) {
    const point = 10 - Math.round((Math.abs(y - (top + bottom) / 2) * 10) / (ROW_HEIGHT / 2))
    for (let x = left; x < arrow + point; x++) {
      canvas.blend(
        x,
        y,
        killerColour,
        0.55 + 0.45 * Math.min(1, ((x - left) / (arrow - left)) * 1.3),
      )
    }
    for (let x = arrow + point; x < RIGHT_EDGE; x++) {
      canvas.blend(x, y, victimColour, 1 - 0.45 * ((x - arrow) / (RIGHT_EDGE - arrow)))
    }
  }

  drawPortrait(canvas, left, top, killerColour, row.killer === 'me' ? row : undefined)
  drawName(canvas, left + PORTRAIT_WIDTH + 14, top, killerName)
  canvas.fill(arrow - iconsWidth, top + 9, 78, 8, WHITE)
  canvas.fill(arrow - iconsWidth + 22, top + 17, 10, 9, WHITE)
  if (row.headshot) drawCrosshair(canvas, arrow - 22, top + ROW_HEIGHT / 2 - 1)
  drawName(canvas, arrow + 18, top, victimName)
  drawPortrait(canvas, RIGHT_EDGE - PORTRAIT_WIDTH, top, victimColour)

  if (row.killer === 'me') drawFrame(canvas, left, 1, top)
  if (row.victim === 'me') drawFrame(canvas, RIGHT_EDGE - 1, -1, top)
  if (row.assistedByMe) drawBadge(canvas, left - 40, top)
}

function drawPortrait(canvas: Canvas, x: number, top: number, colour: Rgb, own?: FeedRow): void {
  canvas.fill(x, top, PORTRAIT_WIDTH, ROW_HEIGHT, own ? YELLOW : colour)
  const hair = own?.hairCoversFrame ? 0 : 14
  canvas.fill(x + hair, top, PORTRAIT_WIDTH - hair - 8, ROW_HEIGHT, HAIR)
  canvas.fill(x + 24, top + 9, 20, 22, SKIN)
}

/** The thin line around the player's portrait, with a pointer halfway up. */
function drawFrame(canvas: Canvas, x: number, inward: 1 | -1, top: number): void {
  const bottom = top + ROW_HEIGHT - 1
  for (let y = top; y <= bottom; y++) {
    canvas.blend(x, y, YELLOW, 1)
    canvas.blend(x + inward, y, YELLOW, 1)
  }
  for (let i = 0; i < 150; i++) {
    const strength = Math.min(1, (150 - i) / 70)
    for (const y of [top, top + 1, bottom - 1, bottom]) {
      canvas.blend(x + inward * i, y, YELLOW, strength)
    }
  }
  drawPointer(canvas, x, inward, (top + bottom) / 2, 8)
}

function drawPointer(canvas: Canvas, x: number, inward: 1 | -1, y: number, size: number): void {
  for (let i = 1; i <= size; i++) {
    const half = size - i
    for (let dy = -half; dy <= half; dy++)
      canvas.blend(x - inward * i, Math.round(y + dy), YELLOW, 1)
  }
}

function drawBadge(canvas: Canvas, x: number, top: number): void {
  canvas.fill(x, top, 30, 18, TEAL)
  canvas.fill(x + 6, top + 2, 20, 14, HAIR)
  canvas.fill(x, top, 4, 18, YELLOW)
  drawPointer(canvas, x, 1, top + 8.5, 6)
}

/** White strokes that stand in for letters. */
function drawName(canvas: Canvas, x: number, top: number, width: number): void {
  for (let i = 0; i + 8 <= width; i += 12) {
    canvas.fill(x + i, top + 10, 2, 14, WHITE)
    canvas.fill(x + i, top + 10 + (i % 5) * 2, 8, 2, WHITE)
  }
}

/** Four lines around an empty middle, with a small triangle in each corner. */
function drawCrosshair(canvas: Canvas, centreX: number, centreY: number): void {
  for (let dy = -12; dy <= 12; dy++) {
    for (let dx = -12; dx <= 12; dx++) {
      const [near, far] = [Math.abs(dx), Math.abs(dy)].sort((a, b) => a - b)
      const isLine = near <= 1 && far >= 4
      const isTriangle = near >= 5 && near + far <= 13
      if (isLine || isTriangle) canvas.blend(centreX + dx, centreY + dy, WHITE, 1)
    }
  }
}

class Canvas implements RgbImage {
  readonly data: Uint8Array
  readonly width: number
  readonly height: number
  private readonly stretch: number

  constructor(width: number, height: number, background: Rgb, stretch = 1) {
    this.width = width
    this.height = height
    this.stretch = stretch
    this.data = new Uint8Array(width * height * 3)
    for (let i = 0; i < this.data.length; i++) this.data[i] = background[i % 3]
  }

  /** Mixes a colour into one pixel. A stretched image widens it, keeping the right edge in place. */
  blend(x: number, y: number, colour: Rgb, strength: number): void {
    const from = Math.round(RIGHT_EDGE - (RIGHT_EDGE - x) * this.stretch)
    const to = Math.round(RIGHT_EDGE - (RIGHT_EDGE - x - 1) * this.stretch)
    if (y < 0 || y >= this.height) return
    for (let column = Math.max(0, from); column < Math.min(this.width, to); column++) {
      const at = (y * this.width + column) * 3
      for (let i = 0; i < 3; i++) {
        this.data[at + i] += Math.round((colour[i] - this.data[at + i]) * strength)
      }
    }
  }

  fill(x: number, y: number, width: number, height: number, colour: Rgb): void {
    for (let dy = 0; dy < height; dy++) {
      for (let dx = 0; dx < width; dx++) this.blend(x + dx, y + dy, colour, 1)
    }
  }
}
