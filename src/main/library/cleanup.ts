import type { Video } from '../../shared/library.ts'

export interface StorageRules {
  /** Bytes. */
  cap: number
  /** Delete full recordings before any clip. */
  recordingsFirst: boolean
}

/**
 * Picks the videos to delete to get back under the cap, oldest first. Starred
 * videos are never picked, and neither is the one being recorded.
 */
export function planCleanup(videos: Video[], { cap, recordingsFirst }: StorageRules): Video[] {
  const rank = (video: Video) => (recordingsFirst && video.kind === 'recording' ? 0 : 1)
  const candidates = videos
    .filter((video) => !video.starred && !video.unfinished)
    .sort((a, b) => rank(a) - rank(b) || a.recordedAt - b.recordedAt)

  let excess = totalSize(videos) - cap
  return candidates.filter((video) => {
    if (excess <= 0) return false
    excess -= video.size
    return true
  })
}

export function totalSize(videos: Video[]): number {
  return videos.reduce((sum, video) => sum + video.size, 0)
}
