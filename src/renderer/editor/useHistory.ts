import { useCallback, useState } from 'react'

interface History<T> {
  versions: T[]
  /** Which of the versions counts. */
  current: number
  /** A change that is still going on, such as an edge being dragged. */
  draft?: T
}

/** A value whose changes can be undone. */
export function useHistory<T>(initial: T) {
  // Two changes can come before the page is drawn again, so each one builds on the
  // latest history and not on the one that was drawn.
  const [history, setHistory] = useState<History<T>>({ versions: [initial], current: 0 })
  const { versions, current, draft } = history
  const change = useCallback((next: T | ((old: T) => T), isDone = true) => {
    setHistory(({ versions, current, draft }) => {
      const value = next instanceof Function ? next(draft ?? versions[current]) : next
      if (!isDone) return { versions, current, draft: value }
      if (JSON.stringify(value) === JSON.stringify(versions[current])) return { versions, current }
      return { versions: [...versions.slice(0, current + 1), value], current: current + 1 }
    })
  }, [])
  const move = (steps: number) =>
    setHistory(({ versions, current }) => ({
      versions,
      current: Math.max(0, Math.min(versions.length - 1, current + steps)),
    }))

  return {
    value: draft ?? versions[current],
    /** Without a change that is still going on. */
    settled: versions[current],
    /** Can always be the same function. `isDone` is false while a change is still going on. */
    change,
    undo: current > 0 ? () => move(-1) : undefined,
    redo: current < versions.length - 1 ? () => move(1) : undefined,
  }
}
