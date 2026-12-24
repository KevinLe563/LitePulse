import { useEffect, useState } from 'react'

const KEY = 'volume'

/** How loud videos are played, which stays the same from one to the next. From 0 to 1. */
export function useVolume() {
  const [volume, setVolume] = useState(() => Number(localStorage.getItem(KEY) ?? 1))
  useEffect(() => localStorage.setItem(KEY, `${volume}`), [volume])
  return [volume, setVolume] as const
}
