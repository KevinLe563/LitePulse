import { spawn } from 'node:child_process'
import { constants, setPriority } from 'node:os'

export interface VideoInfo {
  /** Seconds. */
  duration: number
  width: number
  height: number
  /** Frames per second, on average. */
  fps: number
  hasAudio: boolean
}

export class FfmpegError extends Error {
  override name = 'FfmpegError'
}

interface RunOptions {
  signal?: AbortSignal
  /** Leaves the processor to everything else, such as a game. */
  isPatient?: boolean
  /** What FFmpeg gets to read as `pipe:0`. */
  input?: string
  /** Called with whatever FFmpeg writes to `pipe:1`. */
  onOutput?: (data: Buffer) => void
  /** Called with the seconds of video written so far. This uses `pipe:1` itself. */
  onProgress?: (seconds: number) => void
}

/** Runs FFmpeg for short jobs. The recorder keeps its own long-running process. */
export class Ffmpeg {
  readonly path: string

  constructor(path: string) {
    this.path = path
  }

  /** Resolves with what FFmpeg logged, or rejects with its last few lines. */
  run(args: string[], options: RunOptions = {}): Promise<string> {
    const { signal, isPatient, input, onOutput, onProgress } = options
    const progress = onProgress ? ['-progress', 'pipe:1'] : []
    const child = spawn(this.path, ['-hide_banner', '-nostats', '-y', ...progress, ...args], {
      stdio: [
        input === undefined ? 'ignore' : 'pipe',
        onOutput || onProgress ? 'pipe' : 'ignore',
        'pipe',
      ],
      windowsHide: true,
      signal,
    })

    try {
      if (isPatient && child.pid) setPriority(child.pid, constants.priority.PRIORITY_LOW)
    } catch {
      // It has already ended.
    }

    let log = ''
    child.stderr?.setEncoding('utf8').on('data', (text: string) => {
      log += text
    })
    child.stdout?.on('data', (data: Buffer) => {
      if (onOutput) return onOutput(data)
      const microseconds = [...`${data}`.matchAll(/out_time_us=(\d+)/g)].at(-1)?.[1]
      if (microseconds) onProgress?.(Number(microseconds) / 1e6)
    })
    // FFmpeg may be gone before it has read everything. The way it ends says why.
    child.stdin?.on('error', () => {}).end(input)

    return new Promise((resolve, reject) => {
      child.on('error', reject)
      child.on('close', (code) => {
        if (code === 0) resolve(log)
        else reject(new FfmpegError(lastLines(log) || `FFmpeg stopped with code ${code}`))
      })
    })
  }

  async probe(file: string): Promise<VideoInfo> {
    // Without an output FFmpeg prints what it found and then fails, which is fine here.
    const log = await this.run(['-i', file]).catch((error: Error) => {
      if (error instanceof FfmpegError) return error.message
      throw error
    })
    const time = log.match(/Duration: (\d+):(\d+):([\d.]+)/)
    const size = log.match(/Video: .*?, (\d{2,5})x(\d{2,5})/)
    if (!time || !size) throw new FfmpegError(`Not a video LitePulse can read: ${file}`)
    return {
      duration: Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]),
      width: Number(size[1]),
      height: Number(size[2]),
      fps: Number(log.match(/Video: .*?, ([\d.]+) fps/)?.[1] ?? 30),
      hasAudio: /Stream #.*Audio:/.test(log),
    }
  }
}

export function lastLines(log: string, count = 30): string {
  return log.trim().split(/\r?\n/).slice(-count).join('\n')
}
