import type { Settings } from '../../shared/settings.ts'
import type { Ffmpeg } from './ffmpeg.ts'

export interface Encoder {
  codec: 'h264_nvenc' | 'h264_amf' | 'h264_qsv' | 'h264_mf' | 'libx264'
  /**
   * What the encoder is given: the frame as it sits on the graphics card, a copy
   * in memory, or a copy already converted to the NV12 pixel format.
   */
  input: 'gpu' | 'memory' | 'nv12'
}

/**
 * Best first. A laptop often has two graphics cards, and the one that shows the
 * picture is not always the one that can encode it, hence the copies in memory.
 */
const ENCODERS: Encoder[] = [
  { codec: 'h264_nvenc', input: 'gpu' },
  { codec: 'h264_amf', input: 'gpu' },
  { codec: 'h264_nvenc', input: 'memory' },
  { codec: 'h264_qsv', input: 'nv12' },
  { codec: 'h264_amf', input: 'memory' },
  { codec: 'h264_mf', input: 'nv12' },
  { codec: 'libx264', input: 'nv12' },
]

/** Filters that turn a captured frame on the graphics card into what the encoder takes. */
export const ENCODER_FILTERS: Record<Encoder['input'], string[]> = {
  gpu: [],
  memory: ['hwdownload', 'format=bgra'],
  nv12: ['hwdownload', 'format=bgra', 'scale=out_color_matrix=bt709:out_range=tv', 'format=nv12'],
}

/** Finds the first encoder that works on this computer, by encoding a few blank frames. */
export async function findEncoder(ffmpeg: Ffmpeg): Promise<Encoder> {
  for (const encoder of ENCODERS) {
    const filters = [
      'color=black:size=1280x720:rate=30',
      'format=bgra',
      'hwupload',
      ...ENCODER_FILTERS[encoder.input],
    ]
    const works = await ffmpeg
      .run([
        ...['-init_hw_device', 'd3d11va=gpu', '-filter_hw_device', 'gpu'],
        ...['-filter_complex', `${filters.join(',')}[video]`],
        ...['-map', '[video]', '-frames:v', '5'],
        ...encoderArgs(encoder, { width: 1280, height: 720, fps: 30, quality: 'balanced' }),
        ...['-f', 'null', '-'],
      ])
      .then(
        () => true,
        () => false,
      )
    if (works) return encoder
  }
  throw new Error('No video encoder works on this computer.')
}

interface VideoFormat {
  width: number
  height: number
  fps: number
  quality: Settings['quality']
}

/** Megabits per second for 1080p at 60 frames per second. */
const BITRATES: Record<Settings['quality'], number> = { small: 6, balanced: 12, high: 20 }

/** In kilobits per second. A small picture needs relatively more than a big one. */
export function videoBitrate({ width, height, fps, quality }: VideoFormat): number {
  const pixels = (width * height) / (1920 * 1080)
  return Math.round(BITRATES[quality] * 1000 * pixels ** 0.75 * (fps / 60) ** 0.5)
}

export function encoderArgs({ codec }: Encoder, format: VideoFormat): string[] {
  const bitrate = videoBitrate(format)
  return [
    ...['-c:v', codec],
    ...CODEC_ARGS[codec],
    ...['-b:v', `${bitrate}k`, '-maxrate', `${bitrate * 1.5}k`, '-bufsize', `${bitrate * 2}k`],
    // One keyframe a second, because clips are cut at keyframes.
    ...['-g', '600', '-bf', '0', '-force_key_frames', 'expr:gte(t,n_forced)'],
  ]
}

const CODEC_ARGS: Record<Encoder['codec'], string[]> = {
  h264_nvenc: ['-preset', 'p4', '-rc', 'vbr', '-spatial-aq', '1', '-forced-idr', '1'],
  h264_amf: ['-quality', 'balanced', '-rc', 'vbr_peak', '-forced_idr', '1'],
  h264_qsv: ['-preset', 'fast', '-forced_idr', '1'],
  h264_mf: ['-hw_encoding', '1'],
  libx264: ['-preset', 'ultrafast'],
}
