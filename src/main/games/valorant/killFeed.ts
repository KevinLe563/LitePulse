/**
 * Finds the player's own rows in VALORANT's kill feed.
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

/** Packed RGB pixels, three bytes each, scaled so that the game image is 1080 px tall. */
export interface RgbImage {
  width: number
  height: number
  data: Uint8Array
}

export interface OwnRow {
  kind: 'kill' | 'death' | 'assist'
  /** Top edge of the row. */
  y: number
  /** Outer edge of the player's yellow frame or badge. */
  x: number
  /** Where the killer's half meets the victim's half. */
  arrow: number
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
const WHITE = 16

export function findOwnRows(image: RgbImage): OwnRow[] {
  const pixels = classify(image)
  const rows: OwnRow[] = []

  for (const { leftIsTeal, x, y } of findArrows(pixels)) {
    const band = measureRow(pixels, x, y, leftIsTeal)
    if (!band || rows.some((row) => Math.abs(row.y - band.top) < ROW_HEIGHT / 2)) continue
    const arrow = measureArrow(pixels, band, x, leftIsTeal)

    const headshot = hasHeadshotIcon(pixels, band, arrow)
    if (!leftIsTeal) {
      const x = findFrame(pixels, band, arrow + MIN_REACH, arrow + VICTIM_REACH, 'right')
      if (x !== undefined) rows.push({ kind: 'death', y: band.top, x, arrow, headshot })
      continue
    }
    const from = arrow - KILLER_REACH
    const to = arrow - MIN_REACH
    const frame = findFrame(pixels, band, from, to, 'left')
    if (frame !== undefined) {
      rows.push({ kind: 'kill', y: band.top, x: frame, arrow, headshot })
      continue
    }
    const badge = findAssistBadge(pixels, band, from, to)
    if (badge !== undefined) rows.push({ kind: 'assist', y: band.top, x: badge, arrow, headshot })
  }
  return rows.sort((a, b) => a.y - b.y)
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
    } else if (Math.min(r, g, b) >= 185) {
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

/** Finds every place where a teal block and a red block meet, a row's height tall. */
function findArrows(pixels: Pixels): Arrow[] {
  const { width, height } = pixels
  const teal = sumTable(pixels, TEAL)
  const red = sumTable(pixels, RED)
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
      const tealLeft = blockSum(teal, width, left, y, blockWidth, blockHeight)
      const redLeft = blockSum(red, width, left, y, blockWidth, blockHeight)
      if (tealLeft < 0.6 * area && redLeft < 0.6 * area) continue

      const leftIsTeal = tealLeft >= redLeft
      const other = blockSum(leftIsTeal ? red : teal, width, right, y, blockWidth, blockHeight)
      if (other < 0.6 * area) continue
      found.push({ x, y, leftIsTeal, score: Math.max(tealLeft, redLeft) + other })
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
  const isRowLine = (line: number) => {
    if (line < 0 || line >= pixels.height) return false
    let hits = 0
    for (let dx = 0; dx < 8; dx++) {
      if (has(pixels, arrow - 1 - dx, line, before)) hits++
      if (has(pixels, arrow + 14 + dx, line, after)) hits++
    }
    return hits >= 9
  }
  // Thin overlay lines can cross a row, but the gap to the next row is five lines.
  const nextRowLine = (line: number, step: number) =>
    [1, 2, 3, 4].map((n) => line + n * step).find(isRowLine)

  let top = y + 12
  let bottom = y + 12
  for (let line = nextRowLine(top, -1); line !== undefined; line = nextRowLine(top, -1)) top = line
  for (let line = nextRowLine(bottom, 1); line !== undefined; line = nextRowLine(bottom, 1)) {
    bottom = line
  }
  const height = bottom - top + 1
  return height >= MIN_ROW_HEIGHT && height <= MAX_ROW_HEIGHT ? { top, bottom } : undefined
}

/** The first column that is mostly the victim's colour. */
function measureArrow(pixels: Pixels, band: Band, x: number, leftIsTeal: boolean): number {
  const after = leftIsTeal ? RED : TEAL
  for (let column = x - 12; column <= x + 24; column++) {
    if (columnShare(pixels, column, band.top, band.bottom, after) >= 0.5) return column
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

/**
 * The headshot icon sits just before the arrow. It looks the same mirrored both
 * ways and has an empty middle, which no weapon icon does.
 */
function hasHeadshotIcon(pixels: Pixels, { top, bottom }: Band, arrow: number): boolean {
  const height = 24
  const y = Math.round((top + bottom + 1 - height) / 2)
  for (const width of [24, 32]) {
    for (let x = arrow - width - 18; x <= arrow - width; x++) {
      if (x >= 0 && isCrosshair(pixels, x, y, width, height)) return true
    }
  }
  return false
}

function isCrosshair(pixels: Pixels, x: number, y: number, width: number, height: number) {
  let white = 0
  let mirrored = 0
  for (let dy = 0; dy < height; dy++) {
    for (let dx = 0; dx < width; dx++) {
      if (!has(pixels, x + dx, y + dy, WHITE)) continue
      const isMiddle = Math.abs(dx - width / 2 + 0.5) < 3 && Math.abs(dy - height / 2 + 0.5) < 3
      if (isMiddle) return false
      white++
      if (isNear(pixels, x + width - 1 - dx, y + dy, WHITE)) mirrored++
      if (isNear(pixels, x + dx, y + height - 1 - dy, WHITE)) mirrored++
    }
  }
  const fill = white / (width * height)
  return fill >= 0.1 && fill <= 0.45 && mirrored / (2 * white) >= 0.88
}

const has = ({ width, flags }: Pixels, x: number, y: number, flag: number) =>
  (flags[y * width + x] & flag) !== 0

function isNear(pixels: Pixels, x: number, y: number, flag: number): boolean {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) if (has(pixels, x + dx, y + dy, flag)) return true
  }
  return false
}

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

/** Running totals of one colour, so that any block can be counted in four lookups. */
function sumTable({ width, height, flags }: Pixels, flag: number): Uint32Array {
  const stride = width + 1
  const sums = new Uint32Array(stride * (height + 1))
  for (let y = 0; y < height; y++) {
    let line = 0
    for (let x = 0; x < width; x++) {
      if (flags[y * width + x] & flag) line++
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + line
    }
  }
  return sums
}

function blockSum(sums: Uint32Array, width: number, x: number, y: number, w: number, h: number) {
  const stride = width + 1
  const top = y * stride
  const bottom = (y + h) * stride
  return sums[bottom + x + w] - sums[bottom + x] - sums[top + x + w] + sums[top + x]
}
