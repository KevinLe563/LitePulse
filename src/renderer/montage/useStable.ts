import { useMemo } from 'react'

/** Returns the same object for as long as its contents are the same. */
export function useStable<T>(value: T): T {
  const contents = JSON.stringify(value)
  // biome-ignore lint/correctness/useExhaustiveDependencies: The contents are what counts.
  return useMemo(() => value, [contents])
}
