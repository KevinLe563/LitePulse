import { useState } from 'react'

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
  const move = (steps: number) =>
    setHistory(({ versions, current }) => ({
      versions,
      current: Math.max(0, Math.min(versions.length - 1, current + steps)),
    }))

  return {
    value: draft ?? versions[current],
    change(value: T, isDone = true) {
      setHistory(({ versions, current }) => {
        if (!isDone) return { versions, current, draft: value }
        if (value === versions[current]) return { versions, current }
        return { versions: [...versions.slice(0, current + 1), value], current: current + 1 }
      })
    },
    undo: current > 0 ? () => move(-1) : undefined,
    redo: current < versions.length - 1 ? () => move(1) : undefined,
  }
}
