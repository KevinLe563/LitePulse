import { describe, expect, it } from 'vitest'
import { Ffmpeg } from '../src/main/ffmpeg/ffmpeg.ts'
import { findScaler } from '../src/main/ffmpeg/scalers.ts'
import { FFMPEG, hasFfmpeg } from './support/ffmpeg.ts'

/** FFmpeg on a computer whose graphics card is really the processor, running the given filters. */
class PretendCard extends Ffmpeg {
  constructor(private readonly filters: string) {
    super(FFMPEG)
  }

  override run(args: string[]): Promise<string> {
    const shrink = /scale_d3d11=width=(\d+):height=(\d+):format=nv12/
    const withoutDevice = args.slice(args.indexOf('-filter_complex'))
    return super.run(
      withoutDevice.map((arg) =>
        arg
          .replace(shrink, `scale=$1:$2:flags=lanczos:out_range=tv:${this.filters}`)
          .replace(/hwupload|hwdownload/g, 'null'),
      ),
    )
  }
}

describe.skipIf(!hasFfmpeg)('findScaler', () => {
  it.concurrent.each([
    ['gpu', 'does it right', 'out_color_matrix=bt601'],
    ['gpu', 'always rounds down', 'out_color_matrix=bt601,lutyuv=y=val-1:u=val-1:v=val-1'],
    ['cpu', 'uses the wrong colour matrix', 'out_color_matrix=bt709'],
    ['cpu', 'makes the picture brighter', 'out_color_matrix=bt601,eq=brightness=0.05'],
    ['cpu', 'gives an empty picture', 'out_color_matrix=bt601,lutyuv=y=16:u=128:v=128'],
    ['cpu', "can't do it", 'out_color_matrix=missing'],
  ])('picks the %s when the graphics card %s', async (scaler, _, filters) => {
    expect(await findScaler(new PretendCard(filters))).toBe(scaler)
  })
})
