import type { PointerEvent as ReactPointerEvent } from 'react'

/** Follows the mouse from the moment a button is pressed until it is released. */
export function followPointer(
  event: ReactPointerEvent<HTMLElement>,
  onMove: (clientX: number, isDone: boolean) => void,
): void {
  if (event.button !== 0) return
  event.stopPropagation()
  const target = event.currentTarget
  let lastX: number | undefined
  const move = ({ clientX }: PointerEvent) => {
    lastX = clientX
    onMove(clientX, false)
  }
  const stop = () => {
    target.removeEventListener('pointermove', move)
    if (lastX !== undefined) onMove(lastX, true)
  }
  target.setPointerCapture(event.pointerId)
  target.addEventListener('pointermove', move)
  target.addEventListener('lostpointercapture', stop, { once: true })
}
