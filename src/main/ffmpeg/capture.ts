import { AUDIO_BITRATE } from '../../shared/quality.ts'
import type { Settings } from '../../shared/settings.ts'
import { ENCODER_FILTERS, type Encoder, encoderArgs } from './encoders.ts'
import { SCALER_FILTERS, type Scaler } from './scalers.ts'

export interface Size {
  width: number
  height: number
}

/** Where the picture comes from. */
export type CaptureSource =
  /** One window, even when others cover it. Needs Windows 11 to work without a yellow border. */
  | { method: 'window'; handle: number; capture: Size }
  /** Everything on one screen. */
  | { method: 'screen'; output: number; screen: Size; capture: Size }
  /** Any FFmpeg input, for trying the app without a game. */
  | { method: 'input'; args: string[]; capture: Size }

export interface CaptureOptions {
  source: CaptureSource
  scaler: Scaler
  encoder: Encoder
  fps: number
  quality: Settings['quality']
  /** How often the detector gets to see the picture. */
  looksPerSecond: number
  /** Port that the sound arrives on. Left out for a silent recording. */
  audioPort?: number
  file: string
}

/** Sound is sent to FFmpeg in this format. */
export const AUDIO_RATE = 48_000
export const AUDIO_CHANNELS = 2

const LOOK_HEIGHT = 360

/** The size to record a screen at, given the largest height the player wants. */
export function captureSize(screen: Size, maxHeight: number): Size {
  const height = Math.min(screen.height, maxHeight)
  return { width: even((screen.width * height) / screen.height), height: even(height) }
}

/**
 * The size of the images for the detector: the right half and the upper third or
 * so of the game, scaled as if the game were 1080 pixels tall.
 */
export function lookSize({ width, height }: Size): Size {
  return { width: even((width * LOOK_HEIGHT * 3) / height / 2), height: LOOK_HEIGHT }
}

/**
 * Raw images don't say which moment of the video they show. So FFmpeg adds a line of
 * pixels below each image, whose colour is the time in hundredths of a second.
 */
const TIME_LINE = [
  'crop=iw:1:0:0',
  "geq=r='mod(round(T*100),256)':g='mod(floor(round(T*100)/256),256)':b='floor(round(T*100)/65536)'",
]

/** Reads the time from the first pixel of that line. */
export function readTime([red, green, blue]: Uint8Array): number {
  return (red + green * 256 + blue * 65536) / 100
}

/**
 * FFmpeg works for the output that is furthest behind. If that was the detector's, it would
 * collect all frames until the next look, and then lose some while it encodes them at once.
 * So the images for the detector pretend to be far ahead.
 */
const KEEP_BACK = 'setpts=PTS+60/TB'

/**
 * The FFmpeg command for recording. It writes the video to a file, and raw images
 * for the detector to its standard output, each followed by a line with its time.
 */
export function captureArgs(options: CaptureOptions): string[] {
  const { source, encoder, fps, quality, looksPerSecond, audioPort, file } = options
  const { capture } = source
  const look = lookSize(capture)
  const isOnGpu = source.method === 'window' || (source.method === 'screen' && !isScaled(source))

  const inputs: string[] = []
  if (audioPort) {
    const format = ['-f', 's16le', '-ar', `${AUDIO_RATE}`, '-ch_layout', 'stereo']
    inputs.push(...format, '-i', `tcp://127.0.0.1:${audioPort}`)
  }
  if (source.method === 'input') inputs.push(...source.args)

  const graph = [
    `${sourceFilter(options)},split[game][look]`,
    `[game]${chain(isOnGpu ? ENCODER_FILTERS[encoder.input] : ['format=nv12'])}[video]`,
    `[look]${chain([
      `select='isnan(prev_selected_t)+gte(t-prev_selected_t,${1 / looksPerSecond})'`,
      ...(isOnGpu ? ['hwdownload', 'format=bgra'] : []),
      'crop=iw/2:ih/3:iw/2:ih*0.055',
      `scale=${look.width}:${look.height}`,
      'format=gbrp',
    ])},split[image][copy]`,
    `[copy]${chain(TIME_LINE)}[time]`,
    `[image][time]vstack,format=rgb24,${KEEP_BACK}[feed]`,
  ]

  return [
    ...['-hide_banner', '-nostats', '-loglevel', 'warning', '-y'],
    ...inputs,
    ...['-filter_complex', graph.join(';')],
    ...['-map', '[video]', '-fps_mode', 'vfr'],
    ...encoderArgs(encoder, { ...capture, fps, quality }),
    ...(audioPort ? ['-map', '0:a', ...AUDIO_ARGS] : []),
    // This kind of MP4 can be read while it is still being written, and survives a crash.
    ...['-movflags', '+hybrid_fragmented', file],
    ...['-map', '[feed]', '-fps_mode', 'vfr', '-thread_queue_size', '16'],
    // With more threads, FFmpeg hands over each image only when the next one comes.
    ...['-threads', '1', '-f', 'rawvideo', 'pipe:1'],
  ]
}

/**
 * Sound reaches FFmpeg a little after the picture it belongs to. FFmpeg would hold
 * back the capture until the sound has caught up, and frames would be lost. So the
 * sound pretends to be a second ahead until it has passed FFmpeg's scheduler.
 */
const AUDIO_ARGS = [
  ...['-c:a', 'aac', '-b:a', `${AUDIO_BITRATE}k`],
  ...['-af', 'asetpts=PTS+1/TB', '-bsf:a', 'setts=ts=TS-1/TB'],
]

function sourceFilter({ source, scaler, fps, audioPort }: CaptureOptions): string {
  const { width, height } = source.capture
  switch (source.method) {
    case 'window':
      return `gfxcapture=hwnd=${source.handle}:width=${width}:height=${height}:resize_mode=scale_aspect:max_framerate=${fps}`
    case 'screen': {
      const grab = `ddagrab=output_idx=${source.output}:framerate=${fps}`
      return chain([grab, ...(isScaled(source) ? SCALER_FILTERS[scaler](source.capture) : [])])
    }
    case 'input':
      return `[${audioPort ? 1 : 0}:v]scale=${width}:${height}`
  }
}

/** Whether a screen is larger than its recording. */
function isScaled({ screen, capture }: CaptureSource & { method: 'screen' }): boolean {
  return screen.width !== capture.width || screen.height !== capture.height
}

const chain = (filters: string[]) => (filters.length > 0 ? filters.join(',') : 'null')

const even = (value: number) => 2 * Math.round(value / 2)
