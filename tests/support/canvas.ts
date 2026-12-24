import type { RgbImage } from '../../src/main/games/detector.ts'

export type Rgb = [red: number, green: number, blue: number]

/** Something to draw a game on. */
export class Canvas implements RgbImage {
  readonly data: Uint8Array
  readonly width: number
  readonly height: number
  private readonly stretch: number
  private readonly fixed: number

  /**
   * @param stretch Width compared to normal, such as 4 / 3 for a stretched resolution.
   * @param fixed What stays in its place then.
   */
  constructor(width: number, height: number, background: Rgb, stretch = 1, fixed = width) {
    this.width = width
    this.height = height
    this.stretch = stretch
    this.fixed = fixed
    this.data = new Uint8Array(width * height * 3)
    for (let i = 0; i < this.data.length; i++) this.data[i] = background[i % 3]
  }

  /** Mixes a colour into one pixel, or into several if the picture is stretched. */
  blend(x: number, y: number, colour: Rgb, strength: number): void {
    const from = Math.round(this.fixed - (this.fixed - x) * this.stretch)
    const to = Math.round(this.fixed - (this.fixed - x - 1) * this.stretch)
    if (y < 0 || y >= this.height) return
    for (let column = Math.max(0, from); column < Math.min(this.width, to); column++) {
      const at = (y * this.width + column) * 3
      for (let i = 0; i < 3; i++) {
        this.data[at + i] += Math.round((colour[i] - this.data[at + i]) * strength)
      }
    }
  }

  fill(x: number, y: number, width: number, height: number, colour: Rgb, strength = 1): void {
    for (let dy = 0; dy < height; dy++) {
      for (let dx = 0; dx < width; dx++) this.blend(x + dx, y + dy, colour, strength)
    }
  }
}
