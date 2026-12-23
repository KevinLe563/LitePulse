import { useState } from 'react'

/** A value whose changes can be undone. */
export function useHistory<T>(initial: T) {
  const [versions, setVersions] = useState([initial])
  const [current, setCurrent] = useState(0)
  /** A change that is still going on, such as an edge being dragged. */
  const [draft, setDraft] = useState<T>()

  return {
    value: draft ?? versions[current],
    change(value: T, isDone = true) {
      setDraft(isDone ? undefined : value)
      if (!isDone || value === versions[current]) return
      setVersions([...versions.slice(0, current + 1), value])
      setCurrent(current + 1)
    },
    undo: current > 0 ? () => setCurrent(current - 1) : undefined,
    redo: current < versions.length - 1 ? () => setCurrent(current + 1) : undefined,
  }
}
