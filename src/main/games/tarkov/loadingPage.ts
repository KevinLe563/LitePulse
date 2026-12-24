/**
 * Reads the page that Escape from Tarkov shows while it loads a raid.
 *
 * Below the middle, there is a bar with a thin frame. Above it, the game says what it is
 * doing, such as "LOADING MAP…", and how much of that is done. That is in the same place in
 * every language. But a picture moves behind it, so only what is as thin as a letter counts.
 */

import type { Screen } from './screen.ts'

export interface LoadingPage {
  /** What the game is doing, as a picture of the letters. */
  text: Uint8Array
  /** Whether it says how much of that is done, and that this is everything. */
  progress?: 'some' | 'all'
  /** The picture behind that, which only stands still if the game does. In small squares. */
  picture: Float32Array
}

/** Where the frame of the bar begins and ends, and its upper line. */
const BAR = { left: 726, right: 1096, top: 845 }
/** What is above the bar, counted from that line. */
const TEXT = { left: 716, above: 35, width: 300, height: 16 }
/** The first letters of the line below that. No percentage is wider. */
const PROGRESS = { left: 716, above: 18, width: 48, height: 14 }
/** Only "100%" goes as far to the right as this. */
const ALL = 38
const PICTURE = { left: 712, top: 300, width: 384, height: 560 }
const SQUARE = 8

/** Resolves to nothing if the game shows something else. */
export function readLoadingPage(screen: Screen): LoadingPage | undefined {
  const bar = findBar(screen)
  if (!bar) return undefined
  const text = readLetters(screen, bar, TEXT)
  return { text, progress: readProgress(screen, bar), picture: shrinkPicture(screen) }
}

/** Whether the game does the same thing. Some texts have the same words in them. */
export function isSameText(a: LoadingPage, b: LoadingPage): boolean {
  return similarity(a.text, b.text) > 0.85
}

/** Whether the game stood still between two looks. */
export function isStill(a: LoadingPage, b: LoadingPage): boolean {
  const difference = a.picture.reduce((sum, v, i) => sum + Math.abs(v - b.picture[i]), 0)
  return difference < 0.6 * a.picture.length
}

/** The frame of the bar has two thin lines. On a small screen, they can be a bit lower. */
function findBar(screen: Screen): number | undefined {
  const isLine = (row: number) => {
    let misses = 0
    for (let x = BAR.left; x < BAR.right; x++) {
      const around = Math.max(screen.brightness(x, row - 2), screen.brightness(x, row + 2))
      if (screen.brightness(x, row) - around < 25) misses++
      if (misses > 0.2 * (BAR.right - BAR.left)) return false
    }
    return true
  }
  const rows = [0, -1, 1, 2, 3].map((offset) => BAR.top + offset)
  return rows.find((row) => isLine(row) && (isLine(row + 11) || isLine(row + 12)))
}

function readProgress(screen: Screen, bar: number): LoadingPage['progress'] {
  const letters = readLetters(screen, bar, PROGRESS)
  const { width, height } = PROGRESS
  const isUsed = Array.from({ length: width }, (_, x) => {
    let amount = 0
    for (let y = 0; y < height; y++) if (letters[y * width + x] > 25) amount++
    return amount >= 2
  })
  const count = (from: number, to: number) => isUsed.slice(from, to).filter(Boolean).length
  if (count(7, 27) < 8) return undefined
  return count(ALL, width) >= 2 ? 'all' : 'some'
}

interface Area {
  left: number
  above: number
  width: number
  height: number
}

/**
 * What is brighter than its surroundings, and thinner than three pixels. That is what goes
 * away when every pixel becomes as dark as its darkest neighbour, and then the other way round.
 */
function readLetters(screen: Screen, bar: number, area: Area): Uint8Array {
  const { left, above, width, height } = area
  const top = bar - above
  const [columns, rows] = [width + 4, height + 4]
  const light = new Uint8Array(columns * rows)
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      // Letters are grey. Things that have a colour aren't.
      const i = screen.at(left + x - 2, top + y - 2)
      light[y * columns + x] = Math.min(screen.data[i], screen.data[i + 1], screen.data[i + 2])
    }
  }
  const thick = spread(spread(light, columns, Math.min), columns, Math.max)
  const letters = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y + 2) * columns + x + 2
      letters[y * width + x] = Math.min(60, light[i] - thick[i])
    }
  }
  return letters
}

/** Gives every pixel the lowest or highest value around it. */
function spread(picture: Uint8Array, columns: number, choose: typeof Math.min): Uint8Array {
  const sideways = picture.map((value, i) =>
    choose(value, picture[i - 1] ?? value, picture[i + 1] ?? value),
  )
  return sideways.map((value, i) =>
    choose(value, sideways[i - columns] ?? value, sideways[i + columns] ?? value),
  )
}

function shrinkPicture(screen: Screen): Float32Array {
  const { left, top, width, height } = PICTURE
  const columns = width / SQUARE
  const picture = new Float32Array((columns * height) / SQUARE)
  const share = 4 / SQUARE ** 2
  // A quarter of the pixels is enough, and only how green they are.
  for (let y = 0; y < height; y += 2) {
    const first = Math.floor(y / SQUARE) * columns
    const row = screen.at(left, top + y) + 1
    for (let x = 0; x < width; x += 2) {
      picture[first + Math.floor(x / SQUARE)] += share * screen.data[row + 3 * x]
    }
  }
  return picture
}

/** From 0 for pictures that have nothing in common to 1 for the same ones. */
function similarity(a: Uint8Array, b: Uint8Array): number {
  const mean = (picture: Uint8Array) => picture.reduce((sum, v) => sum + v, 0) / picture.length
  const [meanA, meanB] = [mean(a), mean(b)]
  let common = 0
  let powerA = 0
  let powerB = 0
  for (let i = 0; i < a.length; i++) {
    common += (a[i] - meanA) * (b[i] - meanB)
    powerA += (a[i] - meanA) ** 2
    powerB += (b[i] - meanB) ** 2
  }
  return powerA && powerB ? common / Math.sqrt(powerA * powerB) : 0
}
