import { type KeyboardEvent, type ReactNode, useState } from 'react'
import { BetaTag } from '../components/BetaTag.tsx'
import styles from './fields.module.css'

/** Settings that belong together. */
export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className={styles.group} aria-label={title}>
      {title && <h3>{title}</h3>}
      <div className={styles.card}>{children}</div>
    </section>
  )
}

interface RowProps {
  icon?: ReactNode
  title: string
  /** Whether it is still being worked on. */
  isBeta?: boolean
  hint?: ReactNode
}

/** One setting: what it does on the left, and the control on the right. */
export function Row({ icon, title, isBeta, hint, children }: RowProps & { children: ReactNode }) {
  return (
    <div className={styles.row}>
      <Description icon={icon} title={title} isBeta={isBeta} hint={hint} />
      {children}
    </div>
  )
}

interface FieldProps<T> {
  value: T
  onChange: (value: T) => void
}

interface SwitchRowProps extends RowProps, FieldProps<boolean> {
  /** A button to the left of the switch. */
  action?: ReactNode
}

/** A setting that is on or off. A click anywhere in the row changes it. */
export function SwitchRow({ icon, title, hint, action, value, onChange }: SwitchRowProps) {
  return (
    <label className={styles.row}>
      <Description icon={icon} title={title} hint={hint} />
      <input
        type="checkbox"
        className={styles.switch}
        aria-label={title}
        checked={value}
        onChange={(event) => onChange(event.target.checked)}
      />
      {/* The row belongs to the first control in it, which has to be the switch. */}
      {action && <div className={styles.action}>{action}</div>}
    </label>
  )
}

export function Description({ icon, title, isBeta, hint }: RowProps) {
  return (
    <div className={styles.description}>
      {icon}
      <div>
        <p>
          {title} {isBeta && <BetaTag />}
        </p>
        {hint && <p className={styles.hint}>{hint}</p>}
      </div>
    </div>
  )
}

/** Puts a few `Toggle`s next to each other. */
export function Toggles({ children }: { children: ReactNode }) {
  return <div className={styles.toggles}>{children}</div>
}

/** A button that stays pressed, for choosing any number of things from a few. */
export function Toggle({ name, value, onChange }: FieldProps<boolean> & { name: string }) {
  return (
    <button
      type="button"
      className={styles.toggle}
      aria-pressed={value}
      onClick={() => onChange(!value)}
    >
      {name}
    </button>
  )
}

interface NumberFieldProps {
  label: string
  /** What the number counts, such as "GB". */
  unit?: string
  value: number
  min: number
  max: number
  /** The field shows the new number until this is done, and then the value it is given. */
  onChange: (value: number) => Promise<void>
}

/** A whole number. It only counts once the player is done typing. */
export function NumberField({ label, unit, value, min, max, onChange }: NumberFieldProps) {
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
    <label className={`${styles.number} number`} title={`${min} to ${max}`}>
      <input
        type="text"
        inputMode="numeric"
        aria-label={label}
        value={draft ?? value}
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
      {unit}
    </label>
  )
}

/** Sets a key by pressing it. Backspace leaves it without a key. */
export function HotkeyField({ label, value, onChange }: FieldProps<string> & { label: string }) {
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
      title="Backspace removes the hotkey"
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
