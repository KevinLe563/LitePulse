import { Copy } from 'lucide-react'
import type { Video } from '../../shared/library.ts'
import { showProgress, showToast } from '../components/toasts.tsx'
import { call } from '../state.tsx'

/** Copies a clip that is small enough for Discord, so that it only has to be pasted. */
export function DiscordButton({ video, hasLabel }: { video: Video; hasLabel?: boolean }) {
  const label = 'Copy for Discord'
  return (
    <button
      type="button"
      className={hasLabel ? 'button plain' : 'button plain icon'}
      aria-label={label}
      title={hasLabel ? undefined : label}
      onClick={() => copyForDiscord(video)}
    >
      <Copy size={16} />
      {hasLabel && label}
    </button>
  )
}

async function copyForDiscord({ id, title }: Video): Promise<void> {
  let progress: ReturnType<typeof showProgress> | undefined
  // Nothing is sent if the clip is small enough already.
  const stop = window.litepulse.on('copyProgress', (copy) => {
    if (copy.id !== id) return
    progress ??= showProgress(`Shrinking “${title}” for Discord`, () => call('cancelCopy'))
    progress.update(copy.progress)
  })
  const isCopied = await call('copyForDiscord', id)
  stop()
  progress?.close()
  if (isCopied) showToast('Copied. Paste it in Discord with Ctrl+V.')
}
