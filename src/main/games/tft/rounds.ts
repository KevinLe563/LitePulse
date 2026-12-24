import type { RgbImage } from '../detector.ts'

/**
 * Where the rounds against monsters are in the bar at the top, counted from the middle of
 * the picture. In pixels, for a picture that is 1080 pixels tall. The first stage only has
 * such rounds, and the others end with one.
 */
const MONSTERS = [-56, -19, 19, 56, 111]
/** The rounds against other players, and in the middle the one in which nobody fights. */
const OTHERS = [-111, -74, -38, 0, 37, 74]

/** Whether the round is against monsters. The icon of the current one is yellow. */
export function isMonsterRound(image: RgbImage, middle: number): boolean {
  const countAt = (places: number[]) =>
    Math.max(...places.map((place) => countYellow(image, Math.round(middle + place))))
  const monsters = countAt(MONSTERS)
  return monsters >= 25 && monsters > countAt(OTHERS)
}

function countYellow({ width, data }: RgbImage, x: number): number {
  let count = 0
  for (let y = 7; y < 29; y++) {
    for (let column = x - 12; column <= x + 12; column++) {
      const i = 3 * (y * width + column)
      if (data[i] > 190 && data[i + 1] > 140 && data[i + 2] < 110) count++
    }
  }
  return count
}
