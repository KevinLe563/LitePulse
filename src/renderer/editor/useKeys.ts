import { useEffect } from 'react'

/** What to do when a key is pressed, such as "a", "Delete", "shift+ArrowLeft" or "ctrl+z". */
export type Keys = Record<string, (() => void) | undefined>

/** Lets keys do something wherever the focus is, except for where they mean something else. */
export function useKeys(keys: Keys): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (target.closest('dialog, [popover], option, input:not([type="range"])')) return
      const isSlider = target.matches('input[type="range"]:not([aria-label="Position"])')
      if (isSlider && event.key.startsWith('Arrow')) return
      const name = event.key.length === 1 ? event.key.toLowerCase() : event.key
      const action = keys[`${event.ctrlKey ? 'ctrl+' : ''}${event.shiftKey ? 'shift+' : ''}${name}`]
      if (!action) return
      event.preventDefault()
      action()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })
  useEffect(() => {
    // If a button or menu kept the focus after a click, the next key would only put a ring
    // around it.
    const onClick = ({ detail }: MouseEvent) => {
      const isByMouse = detail > 0
      const { activeElement } = document
      if (isByMouse && activeElement?.matches('button, select'))
        (activeElement as HTMLElement).blur()
    }
    window.addEventListener('click', onClick)
    return () => window.removeEventListener('click', onClick)
  }, [])
}
