import { X } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import styles from './toasts.module.css'

interface Toast {
  id: number
  text: string
  /** From 0 to 1. Such a message stays until what it is about is done. */
  progress?: number
  action?: { label: string; run: () => void }
}

const VISIBLE_FOR = 7000

let toasts: Toast[] = []
let lastId = 0
const listeners = new Set<() => void>()

/** Shows a short message at the bottom of the window. */
export function showToast(text: string, action?: Toast['action']): void {
  const id = ++lastId
  setToasts([...toasts.filter((toast) => toast.text !== text), { id, text, action }].slice(-3))
  setTimeout(() => closeToast(id), VISIBLE_FOR)
}

/** Shows a message for as long as something takes. */
export function showProgress(text: string, onCancel: () => void) {
  const id = ++lastId
  const action = { label: 'Cancel', run: onCancel }
  setToasts([...toasts, { id, text, action, progress: 0 }].slice(-3))
  return {
    update: (progress: number) =>
      setToasts(toasts.map((toast) => (toast.id === id ? { ...toast, progress } : toast))),
    close: () => closeToast(id),
  }
}

function closeToast(id: number): void {
  setToasts(toasts.filter((toast) => toast.id !== id))
}

function setToasts(next: Toast[]): void {
  toasts = next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function Toasts() {
  const visible = useSyncExternalStore(subscribe, () => toasts)
  return (
    <div className={styles.toasts} role="status">
      {visible.map(({ id, text, progress, action }) => (
        <div key={id} className={styles.toast}>
          <span>{text}</span>
          {progress !== undefined && (
            <span className={`${styles.progress} number`} aria-hidden="true">
              {Math.floor(progress * 100)}%
            </span>
          )}
          {action && (
            <button
              type="button"
              className={styles.action}
              onClick={() => {
                action.run()
                closeToast(id)
              }}
            >
              {action.label}
            </button>
          )}
          {progress === undefined && (
            <button
              type="button"
              className={styles.close}
              aria-label="Dismiss"
              onClick={() => closeToast(id)}
            >
              <X size={15} />
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
