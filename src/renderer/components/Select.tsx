import styles from './Select.module.css'

interface SelectProps<T> {
  label: string
  value: T
  options: Array<{ value: T; name: string }>
  onChange: (value: T) => void
}

export function Select<T extends string | number>(props: SelectProps<T>) {
  const { label, value, options, onChange } = props
  return (
    <select
      className={styles.select}
      aria-label={label}
      value={options.findIndex((option) => option.value === value)}
      onChange={(event) => onChange(options[Number(event.target.value)].value)}
    >
      {options.map((option, index) => (
        <option key={option.value} value={index}>
          {option.name}
        </option>
      ))}
    </select>
  )
}
