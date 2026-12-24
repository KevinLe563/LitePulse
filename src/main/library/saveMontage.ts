import { join } from 'node:path'
import type { Video } from '../../shared/library.ts'
import { eventsInParts, type MontageRequest, montageRequestSchema } from '../../shared/montage.ts'
import { joinParts } from '../ffmpeg/edit.ts'
import type { VideoInfo } from '../ffmpeg/ffmpeg.ts'
import type { SaveTools } from './saveClip.ts'

/** What videos are made with, in frames per second. A few always go missing. */
const FRAME_RATES = [30, 60, 120]

/** Makes one video of several clips, with a song in the background if there is one. */
export async function saveMontage(request: MontageRequest, tools: SaveTools): Promise<Video> {
  const { title, parts, clipVolume, musicVolume, music } = montageRequestSchema.parse(request)
  const { ffmpeg, encoder, library, settings, onProgress, signal } = tools

  const clips = new Map<string, Pick<Video, 'game' | 'events'> & VideoInfo & { source: string }>()
  for (const id of new Set(parts.map((part) => part.videoId))) {
    const video = library.get(id)
    if (!video) throw new Error('One of the clips no longer exists')
    const { game, events } = video
    const source = library.pathOf(video)
    clips.set(id, { game, events, source, ...(await ffmpeg.probe(source)) })
  }
  const takes = parts.flatMap(({ videoId, start, end }) => {
    const clip = clips.get(videoId)
    return clip ? [{ ...clip, start, end }] : []
  })

  // As good as the best of them, so that none gets worse.
  const [{ width, height }] = takes.toSorted((a, b) => b.width * b.height - a.width * a.height)
  const highest = Math.max(...takes.map((take) => take.fps))
  const fps = FRAME_RATES.find((rate) => highest < rate + 1) ?? highest
  const duration = parts.reduce((sum, { start, end }) => sum + end - start, 0)
  const file = library.newFile('montage', title)
  await joinParts(ffmpeg, {
    parts: takes,
    volume: clipVolume,
    music: music && { source: music.file, start: music.start, volume: musicVolume },
    encoder,
    format: { width, height, fps, quality: settings.quality },
    target: join(library.folder, file),
    onProgress: (seconds) => onProgress(Math.min(1, seconds / duration)),
    signal,
  })

  const [{ game }] = takes
  return library.add({
    kind: 'montage',
    file,
    title,
    game: takes.every((take) => take.game === game) ? game : undefined,
    createdAt: Date.now(),
    duration,
    events: eventsInParts(takes),
    // Nobody wants to lose something that they have put work into.
    starred: true,
  })
}
