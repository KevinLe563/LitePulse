import styles from './VolumeSlider.module.css'

interface VolumeSliderProps {
  label: string
  /** From 0 to 1. */
  value: number
  /** `isDone` is false for as long as it is being dragged. */
  onChange: (value: number, isDone: boolean) => void
}

export function VolumeSlider({ label, value, onChange }: VolumeSliderProps) {
  const finish = () => onChange(value, true)
  return (
    <label className={styles.volume}>
      {label}
      <input
        type="range"
        aria-label={`${label} volume`}
        min="0"
        max="1"
        step="0.05"
        value={value}
        style={{ '--filled': `${100 * value}%` } as React.CSSProperties}
        onChange={(event) => onChange(Number(event.target.value), false)}
        onPointerUp={finish}
        onKeyUp={finish}
        onBlur={finish}
      />
    </label>
  )
}
