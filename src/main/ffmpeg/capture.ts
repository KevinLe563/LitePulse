import { AUDIO_BITRATE } from '../../shared/quality.ts'
import type { Settings } from '../../shared/settings.ts'
import type { View } from '../games/detector.ts'
import { ENCODER_FILTERS, type Encoder, encoderArgs } from './encoders.ts'
import { SCALER_FILTERS, type Scaler } from './scalers.ts'

export interface Size {
  width: number
  height: number
}

/**
 * Where the picture comes from. `sides` is how much of it is cut off, left and right each, and
 * `whole` is the size that its recording would have with them.
 */
export type CaptureSource =
  /** One window, even when others cover it. Needs Windows 11 to work without a yellow border. */
  | { method: 'window'; handle: number; sides: number; whole: Size; capture: Size }
  /** Everything on one screen. */
  | { method: 'screen'; output: number; screen: Size; sides: number; whole: Size; capture: Size }
  /** Any FFmpeg input, for trying the app without a game. */
  | { method: 'input'; args: string[]; capture: Size }

export interface CaptureOptions {
  source: CaptureSource
  scaler: Scaler
  encoder: Encoder
  fps: number
  quality: Settings['quality']
  /** Which part of the picture the detector gets to see. */
  view: View
  /** How often it sees that. */
  looksPerSecond: number
  /** Port that the sound arrives on. Left out for a silent recording. */
  audioPort?: number
  file: string
}

/** Sound is sent to FFmpeg in this format. */
export const AUDIO_RATE = 48_000
export const AUDIO_CHANNELS = 2

/** The size to record a screen at, given the largest height the player wants. */
export function captureSize(screen: Size, maxHeight: number): Size {
  const height = Math.min(screen.height, maxHeight)
  return { width: even((screen.width * height) / screen.height), height: even(height) }
}

/** How much there is left and right of a 16:9 picture in the middle, in pixels each. */
export function sidesOf({ width, height }: Size): number {
  return Math.max(0, Math.floor((width - even((height * 16) / 9)) / 2))
}

/** The size of the images for the detector. They are scaled as if the game were 1080 pixels tall. */
export function lookSize({ width, height }: Size, view: View): Size {
  const { right = width / height / 2 } = view
  return { width: even((right - view.left) * 1080), height: even(view.height * 1080) }
}

/** Filters that turn a picture of the game into an image for the detector. */
export function lookFilters(size: Size, view: View): string[] {
  const look = lookSize(size, view)
  const right = view.right === undefined ? 'iw/2' : `ih*${view.right}`
  return [
    `crop=${right}-ih*${view.left}:ih*${view.height}:iw/2+ih*${view.left}:ih*${view.top}`,
    `scale=${look.width}:${look.height}`,
  ]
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
 * How many pieces of picture and sound can wait for the disk. When it is busy, a single write
 * can take a second. By default only a few fit, and then FFmpeg stops to capture. This is
 * enough for six seconds at 120 frames per second, and takes no memory while nothing waits.
 */
const DISK_QUEUE = 1024

/** FFmpeg writes the times of the frames that it captures to this pipe. */
export const CLOCK_PIPE = 3

/** Reports every frame in the first two seconds, and then one in ten. */
const CLOCK = [
  // Only frames with something attached to them are reported.
  'metadata=add:key=a:value=1',
  `metadata=print:file='pipe\\:${CLOCK_PIPE}':direct=1:enable='lt(t,2)+not(mod(n,10))'`,
]

/** Reads the times of captured frames, in seconds from the start of the video. */
export function readFrameTimes(report: string): number[] {
  return [...report.matchAll(/pts_time:([\d.]+)\s/g)].map(([, time]) => Number(time))
}

/**
 * Windows skips a picture of a window when it comes too soon after the last one. With a limit
 * of 60 per second and a screen that shows just as many, that can be every other picture.
 * So Windows may send twice as many, and FFmpeg drops what is too much.
 *
 * For that, frames are moved to an even grid. At 30 per second, it would be too coarse to
 * keep the sound in step. But screens are much faster than that, so a low limit works there.
 */
function windowTiming(fps: number): { limit: number; isOnGrid: boolean } {
  return fps > 30 ? { limit: 2 * fps, isOnGrid: true } : { limit: 1.1 * fps, isOnGrid: false }
}

/**
 * The FFmpeg command for recording. It writes the video to a file, and raw images
 * for the detector to its standard output, each followed by a line with its time.
 */
export function captureArgs(options: CaptureOptions): string[] {
  const { source, encoder, fps, quality, view, looksPerSecond, audioPort, file } = options
  const { capture } = source
  const isOnGpu = source.method === 'window' || (source.method === 'screen' && !isScaled(source))
  const isOnGrid = source.method === 'window' && windowTiming(fps).isOnGrid

  const inputs: string[] = []
  if (audioPort) {
    const format = ['-f', 's16le', '-ar', `${AUDIO_RATE}`, '-ch_layout', 'stereo']
    inputs.push(...format, '-i', `tcp://127.0.0.1:${audioPort}`)
  }
  if (source.method === 'input') inputs.push(...source.args)

  const graph = [
    `${chain([sourceFilter(options), ...CLOCK])},split[game][look]`,
    `[game]${chain([
      // Encoders share out the space by the frame rate. Without one, they go by the time base.
      ...(isOnGrid ? ['setpts=PTS:strip_fps=1'] : []),
      ...(isOnGpu ? ENCODER_FILTERS[encoder.input] : ['format=nv12']),
    ])}[video]`,
    `[look]${chain([
      `select='isnan(prev_selected_t)+gte(t-prev_selected_t,${1 / looksPerSecond})'`,
      ...(isOnGpu ? ['hwdownload', 'format=bgra'] : []),
      ...lookFilters(capture, view),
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
    ...['-enc_time_base:v', isOnGrid ? `1/${fps}` : '1/90000'],
    // Black bars take next to no space. So without them, the game needs as much as before.
    ...encoderArgs(encoder, {
      ...(source.method === 'input' ? capture : source.whole),
      fps,
      quality,
    }),
    ...(audioPort ? ['-map', '0:a', ...AUDIO_ARGS] : []),
    // This kind of MP4 can be read while it is still being written, and survives a crash.
    ...['-movflags', '+hybrid_fragmented', '-thread_queue_size', `${DISK_QUEUE}`, file],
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
      return `gfxcapture=hwnd=${source.handle}:crop_left=${source.sides}:crop_right=${source.sides}:width=${width}:height=${height}:resize_mode=scale_aspect:max_framerate=${windowTiming(fps).limit}`
    case 'screen': {
      // Windows can hand over old pictures to those who rarely ask.
      const step = Math.max(1, 60 / fps)
      const { screen, sides } = source
      const size = `${screen.width - 2 * sides}x${screen.height}`
      const area = sides > 0 ? `:offset_x=${sides}:video_size=${size}` : ''
      return chain([
        `ddagrab=output_idx=${source.output}:framerate=${step * fps}${area}`,
        ...(step > 1 ? [`framestep=${step}`] : []),
        ...(isScaled(source) ? SCALER_FILTERS[scaler](source.capture) : []),
      ])
    }
    case 'input':
      return `[${audioPort ? 1 : 0}:v]scale=${width}:${height}`
  }
}

/** Whether what is captured of a screen is larger than its recording. */
function isScaled({ screen, sides, capture }: CaptureSource & { method: 'screen' }): boolean {
  return screen.width - 2 * sides !== capture.width || screen.height !== capture.height
}

const chain = (filters: string[]) => (filters.length > 0 ? filters.join(',') : 'null')

const even = (value: number) => 2 * Math.round(value / 2)
