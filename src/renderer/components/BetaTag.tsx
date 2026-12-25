import { useState } from 'react'
import styles from './BetaTag.module.css'

/** Goes next to the name of something unfinished, and says what that means on hover. */
export function BetaTag() {
  const [isOpen, setOpen] = useState(false)
  return (
    <span
      className={styles.tag}
      onPointerEnter={() => setOpen(true)}
      onPointerLeave={() => setOpen(false)}
    >
      Beta
      {isOpen && (
        // Nothing can cover or cut off a popover.
        <span
          ref={(popup) => popup?.showPopover()}
          popover="manual"
          role="tooltip"
          className={styles.popup}
        >
          Still in development. You may run into bugs or missing features.
        </span>
      )}
    </span>
  )
}
