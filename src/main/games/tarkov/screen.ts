import type { RgbImage, View } from '../detector.ts'

/**
 * The middle of the screen, where the pages between two raids show what matters. For every
 * common resolution, these are whole and even numbers of pixels.
 */
export const VIEW: View = { left: -0.35, right: 2 / 15, top: 7 / 30, height: 17 / 30 }

/** Where that is on a widescreen with 1080 lines. All positions in this folder are for one. */
const LEFT = 960 + VIEW.left * 1080
const TOP = VIEW.top * 1080

/** What LitePulse sees of the screen. */
export class Screen {
  private readonly image: RgbImage

  constructor(image: RgbImage) {
    this.image = image
  }

  /** The number of a pixel's first byte. */
  at(x: number, y: number): number {
    return 3 * (Math.round(y - TOP) * this.image.width + Math.round(x - LEFT))
  }

  get data(): Uint8Array {
    return this.image.data
  }

  /** How bright a pixel is. */
  brightness(x: number, y: number): number {
    const i = this.at(x, y)
    return Math.max(this.data[i], this.data[i + 1], this.data[i + 2])
  }
}
