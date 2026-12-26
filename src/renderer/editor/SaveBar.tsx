import { useEffect, useState } from 'react'
import { formatTime } from '../format.ts'
import { call } from '../state.tsx'
import styles from './SaveBar.module.css'

interface SaveBarProps {
  suggestedTitle: string
  /** Seconds. */
  length: number
  onSave: (title: string) => Promise<void>
}

/** How long the new video is, and what it takes to save it. */
export function SaveBar({ suggestedTitle, length, onSave }: SaveBarProps) {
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
        <progress value={progress} aria-label="Saving" />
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
      <span className="quiet number" title="Clip length" data-testid="length">
        {formatTime(length, true)}
      </span>
      <input
        className="text-field"
        aria-label="Clip name"
        value={title ?? suggestedTitle}
        maxLength={100}
        onChange={(event) => setTitle(event.target.value)}
      />
      <button type="submit" className="button primary">
        Save clip
      </button>
    </form>
  )
}
