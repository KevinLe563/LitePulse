import type { PointerEvent as ReactPointerEvent } from 'react'

/** Follows the mouse from the moment a button is pressed until it is released. */
export function followPointer(
  event: ReactPointerEvent<HTMLElement>,
  onMove: (clientX: number, isDone: boolean) => void,
): void {
  if (event.button !== 0) return
  event.stopPropagation()
  let lastX: number | undefined
  const move = ({ clientX }: PointerEvent) => {
    lastX = clientX
    onMove(clientX, false)
  }
  // Keys could change or remove what is being dragged.
  const ignore = (event: KeyboardEvent) => event.stopImmediatePropagation()
  const stop = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('keydown', ignore, true)
    if (lastX !== undefined) onMove(lastX, true)
  }
  event.currentTarget.setPointerCapture(event.pointerId)
  // Unlike the element, the window can't disappear in the meantime.
  window.addEventListener('pointermove', move)
  window.addEventListener('keydown', ignore, true)
  window.addEventListener('lostpointercapture', stop, { once: true })
}
