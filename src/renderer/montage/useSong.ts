import { useEffect, useEffectEvent, useState } from 'react'
import type { Song } from '../../shared/montage.ts'
import { call } from '../state.tsx'

/** Loads a song, which takes a moment. Until then, and without a file, there is none. */
export function useSong(file: string | undefined, onProblem: () => void): Song | undefined {
  const [loaded, setLoaded] = useState<{ file: string; song: Song }>()
  const fail = useEffectEvent(onProblem)
  useEffect(() => {
    if (!file) return
    let isWanted = true
    void call('loadSong', file).then((song) => {
      if (!isWanted) return
      if (song) setLoaded({ file, song })
      else fail()
    })
    return () => {
      isWanted = false
    }
  }, [file])
  return loaded?.file === file ? loaded?.song : undefined
}
