import { PACES, type Pace } from '../../shared/montage.ts'
import styles from './PaceChoice.module.css'

interface PaceChoiceProps {
  pace: Pace
  isDisabled: boolean
  onChange: (pace: Pace) => void
}

const NAMES: Record<Pace, string> = { relaxed: 'Relaxed', normal: 'Normal', fast: 'Fast' }

/** How quickly one clip follows the other. */
export function PaceChoice({ pace, isDisabled, onChange }: PaceChoiceProps) {
  return (
    <fieldset className={styles.choice} aria-label="Pace" disabled={isDisabled}>
      {PACES.map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={value === pace}
          onClick={() => value !== pace && onChange(value)}
        >
          {NAMES[value]}
        </button>
      ))}
    </fieldset>
  )
}
