import { join } from 'node:path'
import { z } from 'zod'
import type { ClipRequest } from '../../shared/api.ts'
import { eventsBetween, type GameEvent } from '../../shared/events.ts'
import type { Segment, Video } from '../../shared/library.ts'
import type { Settings } from '../../shared/settings.ts'
import { copyPart, joinParts } from '../ffmpeg/edit.ts'
import type { Encoder } from '../ffmpeg/encoders.ts'
import type { Ffmpeg } from '../ffmpeg/ffmpeg.ts'
import type { Library } from './library.ts'

const requestSchema = z.object({
  videoId: z.string(),
  title: z.string().trim().min(1).max(100),
  parts: z
    .array(
      z
        .object({ start: z.number().min(0), end: z.number() })
        .refine(({ start, end }) => end - start >= 0.1),
    )
    .min(1)
    .max(100),
})

export interface SaveClipTools {
  ffmpeg: Ffmpeg
  encoder: Encoder
  library: Library
  settings: Pick<Settings, 'fps' | 'quality'>
  /** Called with a number from 0 to 1. */
  onProgress: (progress: number) => void
  signal: AbortSignal
}

/** Makes a new clip from one or more parts of a video. The video itself stays as it is. */
export async function saveClip(request: ClipRequest, tools: SaveClipTools): Promise<Video> {
  const { videoId, title, parts } = requestSchema.parse(request)
  const { ffmpeg, encoder, library, settings, onProgress, signal } = tools
  const video = library.get(videoId)
  if (!video) throw new Error('This video no longer exists')

  const source = library.pathOf(video)
  const file = library.newFile('clip', title)
  const target = join(library.folder, file)
  const duration = parts.reduce((sum, { start, end }) => sum + end - start, 0)
  let saved = parts
  if (parts.length === 1) {
    saved = [await copyPart(ffmpeg, source, parts[0], target)]
  } else {
    const { width, height, hasAudio } = await ffmpeg.probe(source)
    const { fps, quality } = settings
    await joinParts(ffmpeg, {
      source,
      parts,
      hasAudio,
      encoder,
      format: { width, height, fps, quality },
      target,
      onProgress: (seconds) => onProgress(Math.min(1, seconds / duration)),
      signal,
    })
  }
  const events = eventsInParts(video.events, saved)
  const { game } = video
  return library.add({ kind: 'clip', file, title, game, createdAt: Date.now(), duration, events })
}

/** The events that are still visible once the parts have been put behind each other. */
function eventsInParts(events: GameEvent[], parts: Segment[]): GameEvent[] {
  let offset = 0
  return parts.flatMap(({ start, end }) => {
    const visible = eventsBetween(events, start, end, offset)
    offset += end - start
    return visible
  })
}
