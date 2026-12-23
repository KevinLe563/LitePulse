import { Check, Eye } from 'lucide-react'
import { useEffect, useState } from 'react'
import { count, formatTime } from '../format.ts'
import { call } from '../state.tsx'
import styles from './SaveBar.module.css'

interface SaveBarProps {
  suggestedTitle: string
  parts: number
  /** Seconds. */
  length: number
  onPreview: () => void
  onSave: (title: string) => Promise<void>
}

export function SaveBar({ suggestedTitle, parts, length, onPreview, onSave }: SaveBarProps) {
  const [title, setTitle] = useState<string>()
  /** From 0 to 1 while saving. */
  const [progress, setProgress] = useState<number>()
  useEffect(() => window.litepulse.on('saveProgress', setProgress), [])

  const save = async () => {
    setProgress(0)
    await onSave(title?.trim() || suggestedTitle)
    setProgress(undefined)
    setTitle(undefined)
  }

  if (progress !== undefined) {
    return (
      <div className={styles.bar}>
        <progress value={progress} aria-label="Saving the clip" />
        <button type="button" className="button" onClick={() => call('cancelSave')}>
          Cancel
        </button>
      </div>
    )
  }
  return (
    <form
      className={styles.bar}
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <p>
        <strong className="number" data-testid="length">
          {formatTime(length, true)}
        </strong>{' '}
        <span className="quiet">
          {parts > 1 ? `in ${count(parts, 'part')}, joined into one clip` : 'selected'}
        </span>
      </p>
      <input
        aria-label="Name of the clip"
        value={title ?? suggestedTitle}
        maxLength={100}
        onChange={(event) => setTitle(event.target.value)}
      />
      <button
        type="button"
        className="button"
        title="Play only what you keep (P)"
        onClick={onPreview}
      >
        <Eye size={16} />
        Preview
      </button>
      <button type="submit" className="button primary">
        <Check size={17} />
        Save as new clip
      </button>
    </form>
  )
}
