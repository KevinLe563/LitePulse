/**
 * Finds the rows of VALORANT's kill feed, and what the player did in them.
 *
 * A feed row is a bar about 34 px tall (at 1080p): killer on the left, victim on
 * the right, split by an arrow. Teal marks the player's team and red the enemy.
 * The game draws a thin yellow frame around the player's portrait, which is what
 * makes this work in every language and without knowing the player's name:
 *
 *   teal > red, yellow frame at the left end      the player got a kill
 *   red > teal, yellow frame at the right end     the player died
 *   teal > red, small yellow badge on the left    the player got an assist
 *
 * Only the recorded picture is read. Nothing here touches the game itself.
 */

import type { RgbImage } from '../detector.ts'

export interface Row {
  /** Top edge of the row. */
  y: number
  /** Where the killer's half meets the victim's half. */
  arrow: number
  /** Whether the player's team got the kill. */
  isByTeam: boolean
  /** What the player did, if this is a row of theirs. */
  own?: OwnPart
}

export interface OwnPart {
  kind: 'kill' | 'death' | 'assist'
  /** Outer edge of the player's yellow frame or badge. */
  x: number
  headshot: boolean
}

const ROW_HEIGHT = 34
const MIN_ROW_HEIGHT = 28
const MAX_ROW_HEIGHT = 39
/** Width of the portrait inside the yellow frame, on the narrowest layout. */
const PORTRAIT_WIDTH = 50
/** How far the ends of a row can be from its arrow. Names can be long, and 4:3 is stretched. */
const KILLER_REACH = 680
const VICTIM_REACH = 420
const MIN_REACH = 60
/** Room for four assist badges side by side. */
const BADGES_WIDTH = 200

const YELLOW = 1
const VIVID_YELLOW = 2
const TEAL = 4
const RED = 8
/** Names, icons, and what other things write or draw on top of a row. */
const WHITE = 16

/** Finds the rows, from the top to the bottom. */
export function findRows(image: RgbImage): Row[] {
  const pixels = classify(image)
  const rows: Row[] = []

  for (const { leftIsTeal, x, y } of findArrows(pixels)) {
    const band = measureRow(pixels, x, y, leftIsTeal)
    if (!band) continue
    const known = rows.findIndex((row) => Math.abs(row.y - band.top) < ROW_HEIGHT / 2)
    if (rows[known]?.own) continue
    const arrow = measureArrow(pixels, band, x, leftIsTeal)
    const part = findOwnPart(pixels, band, arrow, leftIsTeal)
    const own = part && { ...part, headshot: hasHeadshotIcon(image, band, arrow) }
    const row = { y: band.top, arrow, isByTeam: leftIsTeal, own }
    if (known < 0) rows.push(row)
    // Something in a portrait can look like an arrow too.
    else if (own) rows[known] = row
  }
  return rows.sort((a, b) => a.y - b.y)
}

function findOwnPart(
  pixels: Pixels,
  band: Band,
  arrow: number,
  isByTeam: boolean,
): Pick<OwnPart, 'kind' | 'x'> | undefined {
  if (!isByTeam) {
    const x = findFrame(pixels, band, arrow + MIN_REACH, arrow + VICTIM_REACH, 'right')
    return x === undefined ? undefined : { kind: 'death', x }
  }
  const from = arrow - KILLER_REACH
  const to = arrow - MIN_REACH
  const frame = findFrame(pixels, band, from, to, 'left')
  if (frame !== undefined) return { kind: 'kill', x: frame }
  const badge = findAssistBadge(pixels, band, from, to)
  return badge === undefined ? undefined : { kind: 'assist', x: badge }
}

/** The image reduced to the few colours the feed uses. */
interface Pixels {
  width: number
  height: number
  flags: Uint8Array
}

/** First and last line of a row. */
interface Band {
  top: number
  bottom: number
}

function classify({ width, height, data }: RgbImage): Pixels {
  const flags = new Uint8Array(width * height)
  for (let i = 0, p = 0; i < flags.length; i++, p += 3) {
    const r = data[p]
    const g = data[p + 1]
    const b = data[p + 2]
    if (isYellow(r, g, b)) {
      flags[i] = b <= 0.66 * Math.min(r, g) ? YELLOW | VIVID_YELLOW : YELLOW
    } else if (g >= 120 && g - r >= 42 && b - r >= 16 && g - b >= -14) {
      flags[i] = TEAL
    } else if (r >= 148 && r - g >= 72 && r - b >= 66 && Math.abs(g - b) <= 72) {
      flags[i] = RED
    } else if (r >= 130 && g >= 130 && b >= 130) {
      flags[i] = WHITE
    }
  }
  return { width, height, flags }
}

/**
 * The frame has at least as much green as red, which tells it apart from sand and
 * sunlit walls. Its thin lines come out pale in compressed video, so pale is fine
 * as long as the balance of red and green is right.
 */
function isYellow(r: number, g: number, b: number): boolean {
  if (r < 160 || g < 160 || g - r > 42) return false
  const blueness = b / Math.min(r, g)
  return r - g <= 12 ? blueness <= 0.86 : r - g <= 30 && blueness <= 0.7
}

interface Arrow {
  x: number
  y: number
  leftIsTeal: boolean
  score: number
}

/**
 * Finds every place where a teal block and a red block meet, a row's height tall. White parts
 * don't count, because VALORANT can show graphs with the player's statistics on top of the feed.
 */
function findArrows(pixels: Pixels): Arrow[] {
  const { width, height } = pixels
  const sums = sumTable(pixels)
  const blockWidth = 6
  const blockHeight = 24
  // The arrow's slanted edge is about 10 px wide, so the blocks sit on either side of it.
  const gap = 12
  const area = blockWidth * blockHeight
  const found: Arrow[] = []

  for (let y = 0; y + blockHeight <= height; y += 3) {
    for (let x = blockWidth; x + gap + blockWidth <= width; x += 2) {
      const left = x - blockWidth
      const right = x + gap
      const before = blockSum(sums, width, left, y, blockWidth, blockHeight)
      const most = Math.max(before.teal, before.red)
      if (most < 0.3 * area) continue

      const leftIsTeal = before.teal >= before.red
      const after = blockSum(sums, width, right, y, blockWidth, blockHeight)
      const other = leftIsTeal ? after.red : after.teal
      if (other < 0.3 * area) continue
      const isSolid = (count: number, x: number) =>
        count >= 0.6 * area ||
        count >= 0.8 * (area - countWhite(pixels, x, y, blockWidth, blockHeight))
      if (!isSolid(most, left) || !isSolid(other, right)) continue
      found.push({ x, y, leftIsTeal, score: most + other })
    }
  }

  const arrows: Arrow[] = []
  for (const arrow of found.sort((a, b) => b.score - a.score)) {
    if (arrows.every((a) => Math.abs(a.y - arrow.y) > ROW_HEIGHT / 2)) arrows.push(arrow)
  }
  return arrows
}

/** Finds the row's exact top and bottom by following the two colours up and down from the arrow. */
function measureRow(
  pixels: Pixels,
  arrow: number,
  y: number,
  leftIsTeal: boolean,
): Band | undefined {
  const before = leftIsTeal ? TEAL : RED
  const after = leftIsTeal ? RED : TEAL
  /** Of 16 pixels on a line, how many have the colours that a row has on either side. */
  const count = (line: number, left: number, right: number, step = 1) => {
    if (line < 0 || line >= pixels.height) return 0
    let hits = 0
    for (let dx = 0; dx < 8 * step; dx += step) {
      if (has(pixels, arrow - 1 - dx, line, left)) hits++
      if (has(pixels, arrow + 14 + dx, line, right)) hits++
    }
    return hits
  }
  /** Whether there is text on a line, or it is the blurred edge of a row in front of something bright. */
  const isHalfWhite = (line: number) => {
    const hits = count(line, before, after, 3)
    return hits >= 4 && hits + count(line, WHITE, WHITE, 3) >= 14
  }
  const findEdge = (step: 1 | -1) => {
    let edge = y + 12
    // Thin lines can cross a row, but the gap to the next row is five lines.
    let missing = 0
    for (let line = edge + step; missing < 4; line += step) {
      if (count(line, before, after) >= 9) {
        edge = line
        missing = 0
      } else {
        missing = isHalfWhite(line) ? Math.max(missing, 1) : missing + 1
      }
    }
    return edge
  }

  const top = findEdge(-1)
  const bottom = findEdge(1)
  const height = bottom - top + 1
  return height >= MIN_ROW_HEIGHT && height <= MAX_ROW_HEIGHT ? { top, bottom } : undefined
}

/** The first column that is mostly the victim's colour. */
function measureArrow(pixels: Pixels, band: Band, x: number, leftIsTeal: boolean): number {
  const after = leftIsTeal ? RED : TEAL
  for (let column = x - 12; column <= x + 24; column++) {
    const white = columnShare(pixels, column, band.top, band.bottom, WHITE)
    const share = columnShare(pixels, column, band.top, band.bottom, after)
    if (share >= 0.25 && share >= 0.5 * (1 - white)) return column
  }
  return x
}

/**
 * Finds the yellow frame: an upright line at the row's end, with lines along the
 * top and bottom of the portrait. Yellow scenery behind the feed does not stop at
 * the row's edges, so the space just outside the frame has to be free of yellow.
 */
function findFrame(
  pixels: Pixels,
  { top, bottom }: Band,
  from: number,
  to: number,
  side: 'left' | 'right',
): number | undefined {
  const inward = side === 'left' ? 1 : -1
  let best: number | undefined
  let bestScore = 0

  for (let x = Math.max(0, from); x <= Math.min(pixels.width - 1, to); x++) {
    const upright = lineShare(pixels, x, inward, top + 2, bottom - 2)
    if (upright < 0.6) continue

    const portraitEnd = x + inward * PORTRAIT_WIDTH
    const upper = edgeShare(pixels, x, portraitEnd, top - 1, top + 2)
    const lower = edgeShare(pixels, x, portraitEnd, bottom - 2, bottom + 1)
    // One side can wash out against a bright background, if the others are clear.
    const score = upright + upper + lower
    if (Math.max(upper, lower) < 0.5 || score < 1.6) continue

    const above = edgeShare(pixels, x, portraitEnd, top - 5, top - 4)
    const below = edgeShare(pixels, x, portraitEnd, bottom + 4, bottom + 5)
    // A pointer sticks out halfway up, so look beside it only near the corners.
    const outside = x - inward * 5
    const beside = Math.max(
      lineShare(pixels, outside, 1, top, top + 6),
      lineShare(pixels, outside, 1, bottom - 6, bottom),
    )
    if (Math.max(above, below, beside) > 0.4) continue

    // Inside the frame is a face. If that is yellow too, this is scenery showing through.
    let inside = 0
    for (let i = 18; i < 46; i++) {
      inside += columnShare(pixels, x + inward * i, top + 6, bottom - 6, YELLOW) / 28
    }
    if (inside > 0.4) continue

    if (score > bestScore) {
      bestScore = score
      best = x
    }
  }
  return best
}

/** An assist shows as a small portrait beside the upper half of the row, with a yellow edge. */
function findAssistBadge(
  pixels: Pixels,
  { top, bottom }: Band,
  from: number,
  to: number,
): number | undefined {
  const badgeBottom = top + Math.round((bottom - top) * 0.5)
  for (let x = Math.max(6, from); x <= Math.min(pixels.width - 8, to); x++) {
    if (columnShare(pixels, x + 1, top + 2, badgeBottom - 1, VIVID_YELLOW) < 0.7) continue
    if (columnShare(pixels, x + 2, top + 2, badgeBottom - 1, VIVID_YELLOW) < 0.7) continue

    const middle = Math.round((top + badgeBottom) / 2)
    const pointer = lineShare(pixels, x - 4, 1, middle - 1, middle + 1)
    const corners = Math.max(
      lineShare(pixels, x - 5, 1, top, top + 3),
      lineShare(pixels, x - 5, 1, badgeBottom - 2, badgeBottom + 1),
    )
    const above = edgeShare(pixels, x, x + 6, top - 5, top - 4)
    const below = edgeShare(pixels, x, x + 6, badgeBottom + 5, bottom)
    if (pointer < 0.6 || Math.max(corners, above, below) > 0.4) continue
    if (startsNear(pixels, { top, bottom }, x + 24, x + BADGES_WIDTH)) return x
  }
  return undefined
}

/** Whether a teammate's row begins between two points, going by the teal behind the portrait. */
function startsNear(pixels: Pixels, { top, bottom }: Band, from: number, to: number): boolean {
  for (let x = from; x <= Math.min(pixels.width - 1, to); x++) {
    if (columnShare(pixels, x, top, bottom, TEAL) >= 0.3) return true
  }
  return false
}

/** A white icon, as the set of pixels that its strokes cover. */
interface Icon {
  /** Distance from the middle to the edges. */
  reachX: number
  reachY: number
  strokes: Uint8Array
  strokeCount: number
  /** How far the icon's middle lies before the arrow. */
  beforeArrow: number
}

/** The headshot icon: a crosshair of four lines, with a small triangle in each corner. */
function drawHeadshotIcon(stretch: number): Icon {
  const reachY = 12
  const reachX = Math.ceil(reachY * stretch)
  const strokes: number[] = []
  for (let y = -reachY; y <= reachY; y++) {
    for (let x = -reachX; x <= reachX; x++) {
      const near = Math.min(Math.abs(x) / stretch, Math.abs(y))
      const far = Math.max(Math.abs(x) / stretch, Math.abs(y))
      const isLine = near <= 1.2 && far >= 4 && far <= 11.5
      const isTriangle = near >= 4.6 && near + far <= 13.2
      strokes.push(isLine || isTriangle ? 1 : 0)
    }
  }
  const strokeCount = strokes.reduce((sum, stroke) => sum + stroke, 0)
  const beforeArrow = Math.round(22 * stretch)
  return { reachX, reachY, strokes: Uint8Array.from(strokes), strokeCount, beforeArrow }
}

/** Normal, and for a 4:3 resolution stretched to 16:9. */
const HEADSHOT_ICONS = [drawHeadshotIcon(1), drawHeadshotIcon(4 / 3)]

function hasHeadshotIcon(image: RgbImage, { top }: Band, arrow: number): boolean {
  return HEADSHOT_ICONS.some((icon) => {
    for (let y = top + 14; y <= top + 18; y++) {
      for (let x = arrow - icon.beforeArrow - 5; x <= arrow - icon.beforeArrow + 5; x++) {
        // Real icons score above 0.6 even when blurred, and anything else below 0.4.
        if (similarity(image, icon, x, y) >= 0.5) return true
      }
    }
    return false
  })
}

/**
 * How well the light and dark parts of the image match an icon, from -1 to 1. This
 * is the correlation, so neither the brightness nor the contrast matters.
 */
function similarity({ width, height, data }: RgbImage, icon: Icon, x: number, y: number): number {
  const { reachX, reachY, strokes, strokeCount } = icon
  if (x < reachX || x + reachX >= width || y < reachY || y + reachY >= height) return 0
  let sum = 0
  let squares = 0
  let onStrokes = 0
  let i = 0
  for (let row = y - reachY; row <= y + reachY; row++) {
    let p = (row * width + x - reachX) * 3
    for (let column = -reachX; column <= reachX; column++, p += 3, i++) {
      const whiteness = Math.min(data[p], data[p + 1], data[p + 2])
      sum += whiteness
      squares += whiteness * whiteness
      if (strokes[i]) onStrokes += whiteness
    }
  }
  const count = strokes.length
  const spread = (squares - sum ** 2 / count) * (strokeCount - strokeCount ** 2 / count)
  return spread > 0 ? (onStrokes - (sum * strokeCount) / count) / Math.sqrt(spread) : 0
}

function countWhite({ width, flags }: Pixels, x: number, y: number, w: number, h: number): number {
  let count = 0
  for (let row = y; row < y + h; row++) {
    for (let i = row * width + x; i < row * width + x + w; i++) if (flags[i] === WHITE) count++
  }
  return count
}

const has = ({ width, flags }: Pixels, x: number, y: number, flag: number) =>
  (flags[y * width + x] & flag) !== 0

/** How much of a column has the given colour. */
function columnShare(pixels: Pixels, x: number, top: number, bottom: number, flag: number): number {
  if (x < 0 || x >= pixels.width) return 0
  let hits = 0
  for (let y = top; y <= bottom; y++) if (has(pixels, x, y, flag)) hits++
  return hits / (bottom - top + 1)
}

/** How much of an upright line is yellow. The line is two pixels thick. */
function lineShare(pixels: Pixels, x: number, step: number, from: number, to: number): number {
  let hits = 0
  for (let y = from; y <= to; y++) {
    if (has(pixels, x, y, YELLOW) || has(pixels, x + step, y, YELLOW)) hits++
  }
  return hits / (to - from + 1)
}

/** How many of the columns between two points have yellow between the given lines. */
function edgeShare(pixels: Pixels, x0: number, x1: number, y0: number, y1: number): number {
  const first = Math.max(0, Math.min(x0, x1))
  const last = Math.min(pixels.width - 1, Math.max(x0, x1))
  const top = Math.max(0, y0)
  const bottom = Math.min(pixels.height - 1, y1)
  let hits = 0
  for (let x = first; x <= last; x++) {
    for (let y = top; y <= bottom; y++) {
      if (has(pixels, x, y, YELLOW)) {
        hits++
        break
      }
    }
  }
  return hits / (last - first + 1)
}

/**
 * Running totals of teal and red, so that any block can be counted in four lookups. One number
 * holds both, teal in the upper half, which is quicker than two tables. The totals of a whole
 * image overflow, but that cancels out for a block of less than 65536 pixels.
 */
function sumTable({ width, height, flags }: Pixels): Uint32Array {
  const stride = width + 1
  const sums = new Uint32Array(stride * (height + 1))
  for (let y = 0; y < height; y++) {
    let line = 0
    for (let x = 0; x < width; x++) {
      const flag = flags[y * width + x]
      if (flag === TEAL) line += 0x10000
      else if (flag === RED) line++
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + line
    }
  }
  return sums
}

function blockSum(sums: Uint32Array, width: number, x: number, y: number, w: number, h: number) {
  const stride = width + 1
  const top = y * stride
  const bottom = (y + h) * stride
  const sum = sums[bottom + x + w] - sums[bottom + x] - sums[top + x + w] + sums[top + x]
  return { teal: sum >>> 16, red: sum & 0xffff }
}
