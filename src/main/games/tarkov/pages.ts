import type { Screen } from './screen.ts'

/**
 * The pages before and after a raid that LitePulse knows by a glance:
 * - `black`: Nothing. Every raid begins and ends with that.
 * - `countdown`: The last seconds before a raid.
 * - `survived` and `dead`: How the raid has ended for the player.
 */
export type Page = 'black' | 'countdown' | 'survived' | 'dead'

/** The pages have a coloured sign in the middle, with a text in it. These are its free edges. */
const COUNTDOWN = { left: 870, right: 1050, rows: [581, 583, 608, 610] }
const RESULT = { left: 820, right: 960, rows: [643, 645, 647, 686, 688] }
/** How far above and below that it is darker, even with the glow around the sign. */
const AROUND = 11

/** On some screens, black is a dark grey. But then everything is equally dark. */
const MAX_BLACK = 30
const MAX_DIFFERENCE = 10
/** Only every so many pixels are looked at for that. */
const STEP = 8

export function recognizePage(screen: Screen): Page | undefined {
  if (hasSign(screen, COUNTDOWN, isRed)) return 'countdown'
  if (hasSign(screen, RESULT, isRed)) return 'dead'
  if (hasSign(screen, RESULT, isGreen)) return 'survived'
  return isBlack(screen) ? 'black' : undefined
}

type Colour = [red: number, green: number, blue: number]

const isRed = ([red, green, blue]: Colour) => red > 90 && Math.max(green, blue) < 0.35 * red
const isGreen = ([red, green, blue]: Colour) =>
  green > 90 && red < 0.8 * green && blue < 0.3 * green

function hasSign(
  screen: Screen,
  { left, right, rows }: typeof RESULT,
  hasColour: (colour: Colour) => boolean,
): boolean {
  let misses = 0
  const colourOf = (x: number, y: number): Colour => {
    const i = screen.at(x, y)
    return [screen.data[i], screen.data[i + 1], screen.data[i + 2]]
  }
  for (let x = left; x < right; x += 4) {
    const outside = [rows[0] - AROUND, (rows.at(-1) ?? 0) + AROUND].map((y) => colourOf(x, y))
    const limit = 0.75 * Math.max(...rows.map((y) => Math.max(...colourOf(x, y))))
    if (Math.max(...outside.flat()) > limit) misses++
    if (!rows.every((y) => hasColour(colourOf(x, y)))) misses++
    if (misses > 4) return false
  }
  return true
}

function isBlack({ data }: Screen): boolean {
  if (!isDarkerThan(MAX_BLACK, data)) return false
  let darkest = MAX_BLACK
  for (let i = 0; i < data.length; i += 3 * STEP) darkest = Math.min(darkest, data[i])
  return isDarkerThan(darkest + MAX_DIFFERENCE, data)
}

/** The game can show something small while it loads, so a few pixels may be brighter. */
function isDarkerThan(limit: number, data: Uint8Array): boolean {
  let amount = 0.005 * (data.length / (3 * STEP))
  for (let i = 0; i < data.length; i += 3 * STEP) {
    if (Math.max(data[i], data[i + 1], data[i + 2]) > limit && --amount < 0) return false
  }
  return true
}
