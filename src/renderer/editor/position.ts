import { useSyncExternalStore } from 'react'

/**
 * Where a player is, in seconds. It changes with every picture, so only what shows it
 * follows it. If the whole page did, it would take a lot of the processor.
 */
export class Position {
  private time = 0
  private readonly listeners = new Set<() => void>()

  readonly get = (): number => this.time

  set(time: number): void {
    if (time === this.time) return
    this.time = time
    for (const listener of this.listeners) listener()
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}

/** Something that depends on the position. Only a new value updates the component. */
export function usePosition<Value extends string | number | undefined>(
  position: Position,
  read: (time: number) => Value,
): Value {
  return useSyncExternalStore(position.subscribe, () => read(position.get()))
}
