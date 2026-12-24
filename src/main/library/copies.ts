import { mkdir, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { Video } from '../../shared/library.ts'
import type { Ffmpeg } from '../ffmpeg/ffmpeg.ts'
import { planShrink, shrink } from '../ffmpeg/shrink.ts'

const MEGABYTE = 1_000_000

/** The video can't be made small enough without becoming hard to watch. */
export class TooLongError extends Error {
  override name = 'TooLongError'
}

interface CopyOptions {
  /** Where the video is. */
  source: string
  limitMB: number
  /** From 0 to 1. Not called if there is nothing to do. */
  onProgress: (progress: number) => void
  signal: AbortSignal
}

/** Smaller copies of videos, for places that only take small files. */
export class Copies {
  private readonly folder: string
  private readonly ffmpeg: Ffmpeg

  constructor(folder: string, ffmpeg: Ffmpeg) {
    this.folder = folder
    this.ffmpeg = ffmpeg
  }

  /** Copies are only needed until they have been pasted. */
  clear(): Promise<void> {
    return rm(this.folder, { recursive: true, force: true, maxRetries: 3 })
  }

  /** Returns a file that is small enough, which is the video itself if it already is. */
  async make({ id, size }: Video, options: CopyOptions): Promise<string> {
    const { source, limitMB, onProgress, signal } = options
    const bytes = limitMB * MEGABYTE
    if (size <= bytes) return source
    onProgress(0)
    const info = await this.ffmpeg.probe(source)
    const plan = planShrink(info, bytes)
    if (!plan) throw new TooLongError(`Too long for ${limitMB} MB`)
    // Everybody in the chat sees the name of the file.
    const folder = join(this.folder, id)
    const target = join(folder, basename(source))
    await mkdir(folder, { recursive: true })
    const { duration } = info
    await shrink(this.ffmpeg, { source, target, bytes, plan, duration, onProgress, signal })
    return target
  }
}
