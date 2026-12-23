import type { Size } from './capture.ts'
import type { Ffmpeg } from './ffmpeg.ts'
import { tryOnGpu } from './tryOnGpu.ts'

/** What shrinks the picture of a screen that is larger than the recording. */
export type Scaler = 'gpu' | 'cpu'

/** Filters that turn a captured frame on the graphics card into a smaller NV12 copy in memory. */
export const SCALER_FILTERS: Record<Scaler, (size: Size) => string[]> = {
  gpu: ({ width, height }) => [
    `scale_d3d11=width=${width}:height=${height}:format=nv12`,
    // Every frame overwrites the one before, so it has to be copied right away.
    'hwdownload',
    'format=nv12',
    // Direct3D converts with the BT.601 colour matrix, but does not label the result.
    'setparams=range=tv:colorspace=smpte170m',
  ],
  cpu: ({ width, height }) => [
    'hwdownload',
    'format=bgra',
    `scale=${width}:${height}:flags=bilinear:out_color_matrix=bt709:out_range=tv`,
    'format=nv12',
  ],
}

/** Rounding makes a difference of up to 0.005, and the wrong colour matrix one of 0.02. */
const MAX_DIFFERENCE = 0.01

/**
 * Finds out whether the graphics card can shrink a picture, which saves the processor a
 * lot of work. Some drivers can't, and others "improve" the colours. So this shrinks a
 * test card in both ways, and compares the two.
 */
export async function findScaler(ffmpeg: Ffmpeg): Promise<Scaler> {
  const size = { width: 1920, height: 1080 }
  const thumbnail = 'scale=64:36:flags=area,format=gbrp'
  const graph = [
    'rgbtestsrc=complement=1:size=2560x1440,format=bgra,hwupload,split[a][b]',
    `[a]${SCALER_FILTERS.gpu(size).join(',')},${thumbnail}[gpu]`,
    `[b]${SCALER_FILTERS.cpu(size).join(',')},${thumbnail}[cpu]`,
    '[gpu][cpu]msad[difference]',
  ]
  const args = ['-filter_complex', graph.join(';'), '-map', '[difference]', '-frames:v', '2']
  const log = await tryOnGpu(ffmpeg, args)
  const difference = Number(log?.match(/msad .*average:([\d.]+)/)?.[1])
  return difference < MAX_DIFFERENCE ? 'gpu' : 'cpu'
}
