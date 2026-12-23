import { type KeyboardEvent, type ReactNode, useState } from 'react'
import styles from './fields.module.css'

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.section}>
      <h2>{title}</h2>
      {children}
    </section>
  )
}

/** One setting: what it does on the left, and the control on the right. */
export function Row(props: { title: string; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div className={styles.row}>
      <div>
        <p className={styles.title}>{props.title}</p>
        {props.hint && <p className="quiet">{props.hint}</p>}
      </div>
      {props.children}
    </div>
  )
}

interface FieldProps<T> {
  label: string
  value: T
  onChange: (value: T) => void
}

export function Switch({ label, value, onChange }: FieldProps<boolean>) {
  return (
    <button
      type="button"
      role="switch"
      className={styles.switch}
      aria-label={label}
      aria-checked={value}
      onClick={() => onChange(!value)}
    />
  )
}

export function CheckBox({ label, value, onChange }: FieldProps<boolean>) {
  return (
    <input
      type="checkbox"
      className={styles.checkBox}
      aria-label={label}
      checked={value}
      onChange={(event) => onChange(event.target.checked)}
    />
  )
}

type SelectProps<T> = FieldProps<T> & { options: Array<[value: T, name: string]> }

export function Select<T extends string | number>(props: SelectProps<T>) {
  const { label, value, options, onChange } = props
  return (
    <select
      className={styles.select}
      aria-label={label}
      value={options.findIndex(([option]) => option === value)}
      onChange={(event) => onChange(options[Number(event.target.value)][0])}
    >
      {options.map(([option, name], index) => (
        <option key={option} value={index}>
          {name}
        </option>
      ))}
    </select>
  )
}

interface NumberFieldProps {
  label: string
  value: number
  min: number
  max: number
  /** The field shows the new number until this is done, and then the value it is given. */
  onChange: (value: number) => Promise<void>
}

/** A whole number. It only counts once the player is done typing. */
export function NumberField({ label, value, min, max, onChange }: NumberFieldProps) {
  const [draft, setDraft] = useState<string>()
  const finish = async () => {
    const number = Math.round(Number(draft))
    if (draft?.trim() && !Number.isNaN(number)) {
      const allowed = Math.min(max, Math.max(min, number))
      setDraft(`${allowed}`)
      if (allowed !== value) await onChange(allowed)
    }
    setDraft(undefined)
  }
  return (
    <input
      type="text"
      inputMode="numeric"
      className={`${styles.number} number`}
      aria-label={label}
      title={`From ${min} to ${max}`}
      value={draft ?? value}
      size={Math.max(2, `${max}`.length)}
      onFocus={(event) => event.target.select()}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={finish}
      onKeyDown={(event) => {
        if (event.key !== 'Enter') return
        // Otherwise the same key press would also answer a question that this brings up.
        event.preventDefault()
        event.currentTarget.blur()
      }}
    />
  )
}

/** Sets a key by pressing it. Backspace leaves it without a key. */
export function HotkeyField({ label, value, onChange }: FieldProps<string>) {
  const [isListening, setIsListening] = useState(false)
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!isListening || event.key === 'Tab') return
    event.preventDefault()
    if (event.key === 'Escape') return setIsListening(false)
    const hotkey = event.key === 'Backspace' ? '' : hotkeyOf(event)
    if (hotkey === undefined) return
    setIsListening(false)
    onChange(hotkey)
  }
  return (
    <button
      type="button"
      className={styles.hotkey}
      aria-label={label}
      onClick={() => setIsListening(true)}
      onBlur={() => setIsListening(false)}
      onKeyDown={onKeyDown}
    >
      {isListening ? 'Press a key' : value || 'None'}
    </button>
  )
}

/** The name that Electron has for a combination of keys, such as "Alt+F8". */
function hotkeyOf(event: KeyboardEvent): string | undefined {
  const { code } = event
  const key =
    code.match(/^(?:Key|Digit)(\w)$/)?.[1] ??
    code.match(/^F\d{1,2}$/)?.[0] ??
    code.replace(/^Numpad(\d)$/, 'num$1').match(/^num\d$/)?.[0] ??
    OTHER_KEYS[code]
  if (!key) return undefined
  const modifiers = [
    event.ctrlKey && 'Ctrl',
    event.altKey && 'Alt',
    event.shiftKey && 'Shift',
  ].filter(Boolean)
  // Letters and digits alone are needed for playing and chatting.
  if (modifiers.length === 0 && key.length === 1) return undefined
  return [...modifiers, key].join('+')
}

const OTHER_KEYS: Record<string, string> = {
  Insert: 'Insert',
  Delete: 'Delete',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
}
