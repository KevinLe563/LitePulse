import { RefreshCw } from 'lucide-react'
import type { UpdateStatus } from '../shared/status.ts'
import { showToast } from './components/toasts.tsx'
import { call, useAppState } from './state.tsx'
import styles from './Version.module.css'

/** The version number in the corner of the window, next to the button for a newer one. */
export function Version() {
  const { version, update, canUpdate } = useAppState()
  return (
    <div className={styles.version}>
      <span className="number">v{version}</span>
      {canUpdate && <Update update={update} />}
    </div>
  )
}

function Update({ update }: { update: UpdateStatus }) {
  switch (update.state) {
    case 'none':
    case 'checking':
      return (
        <button
          type="button"
          className="button plain icon"
          title="Check for updates"
          aria-label="Check for updates"
          aria-busy={update.state === 'checking'}
          onClick={checkForUpdate}
        >
          <RefreshCw size={14} />
        </button>
      )
    case 'downloading':
      return (
        <span className={`number ${styles.progress}`}>Downloading update, {update.percent}%</span>
      )
    case 'ready':
      return (
        <button
          type="button"
          className="button primary"
          title="Restarts LitePulse"
          onClick={() => call('installUpdate')}
        >
          Update to {update.version}
        </button>
      )
  }
}

async function checkForUpdate(): Promise<void> {
  if ((await call('checkForUpdate')) === false) showToast("You're up to date")
}
