import type { LucideIcon } from 'lucide-react'
import { useState } from 'react'
import styles from './ProgramIcon.module.css'

interface ProgramIconProps {
  /** Where to get the icon that Windows shows for a program. */
  address?: string
  /** Shown if there is no such icon. */
  drawn: LucideIcon
}

export function ProgramIcon({ address, drawn: Icon }: ProgramIconProps) {
  const [isMissing, setMissing] = useState(false)
  if (address && !isMissing) {
    return <img className={styles.icon} src={address} alt="" onError={() => setMissing(true)} />
  }
  return (
    <span className={`${styles.icon} ${styles.drawn}`}>
      <Icon size={19} />
    </span>
  )
}
