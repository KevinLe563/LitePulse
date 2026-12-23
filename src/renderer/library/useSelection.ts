import { type MouseEvent, useRef, useState } from 'react'
import type { Video } from '../../shared/library.ts'

/** Lets the player choose some of the videos on a page. */
export function useSelection(videos: Video[]) {
  const [ids, setIds] = useState<ReadonlySet<string>>()
  const lastId = useRef<string>(undefined)

  return {
    isSelecting: ids !== undefined,
    chosen: videos.filter((video) => ids?.has(video.id)),
    start: () => setIds(new Set()),
    stop: () => setIds(undefined),
    chooseAll: () => setIds(new Set(videos.map((video) => video.id))),
    /** Chooses a video or leaves it out, or chooses everything since the last one. */
    toggle: (id: string, isRange: boolean) => {
      const next = new Set(ids)
      const [from, to] = [lastId.current, id].map((id) => videos.findIndex((v) => v.id === id))
      if (isRange && from >= 0) {
        const range = videos.slice(Math.min(from, to), Math.max(from, to) + 1)
        for (const video of range) next.add(video.id)
      } else if (!next.delete(id)) next.add(id)
      lastId.current = id
      setIds(next)
    },
  }
}

/** A video in the list, which a click opens or selects. */
export interface VideoItemProps {
  video: Video
  /** Left out unless the player is selecting videos. */
  isSelected?: boolean
  onClick: (event: MouseEvent) => void
}

/** What makes a button a checkbox while the player is selecting videos. */
export function asCheckbox(isSelected: boolean | undefined) {
  return isSelected !== undefined && ({ role: 'checkbox', 'aria-checked': isSelected } as const)
}
