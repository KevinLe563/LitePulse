import { Ellipsis, FolderSearch, Pencil, Star, Trash2 } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import type { Video } from '../../shared/library.ts'
import { confirm } from '../components/confirm.tsx'
import { showToast } from '../components/toasts.tsx'
import { call } from '../state.tsx'
import styles from './VideoActions.module.css'

export function StarButton({ video: { id, starred } }: { video: Video }) {
  const hint = starred ? 'Remove the star' : 'Star it, so it is never deleted to free up space'
  return (
    <button
      type="button"
      className={`button plain icon ${styles.star}`}
      aria-pressed={starred}
      aria-label="Star"
      title={hint}
      onClick={() => call('updateVideo', id, { starred: !starred })}
    >
      <Star size={17} fill={starred ? 'currentColor' : 'none'} />
    </button>
  )
}

export function VideoMenu({ video }: { video: Video }) {
  const id = useId()
  const menu = useRef<HTMLDivElement>(null)
  const [isRenaming, setIsRenaming] = useState(false)
  const pick = (action: () => void) => () => {
    menu.current?.hidePopover()
    action()
  }

  return (
    <>
      <button
        type="button"
        className="button plain icon"
        aria-label={`More for ${video.title}`}
        popoverTarget={id}
      >
        <Ellipsis size={17} />
      </button>
      <div ref={menu} id={id} popover="auto" className={styles.menu}>
        <button type="button" onClick={pick(() => setIsRenaming(true))}>
          <Pencil size={16} />
          Rename
        </button>
        <button type="button" onClick={pick(() => call('revealVideo', video.id))}>
          <FolderSearch size={16} />
          Show in Explorer
        </button>
        <button type="button" onClick={pick(() => deleteVideo(video))}>
          <Trash2 size={16} />
          Delete
        </button>
      </div>
      {isRenaming && <RenameDialog video={video} onClose={() => setIsRenaming(false)} />}
    </>
  )
}

/** Returns whether the video is gone. */
export async function deleteVideo({ id, title }: Video): Promise<boolean> {
  try {
    await window.litepulse.call('deleteVideo', id, false)
    showToast(`Moved “${title}” to the Recycle Bin.`)
    return true
  } catch {
    const isSure = await confirm({
      title: 'Delete it for good?',
      text: `“${title}” can't be moved to the Recycle Bin. It may be too large for that.`,
      action: 'Delete for good',
    })
    if (isSure) await call('deleteVideo', id, true)
    return isSure
  }
}

function RenameDialog({ video, onClose }: { video: Video; onClose: () => void }) {
  return (
    <dialog ref={(dialog) => dialog?.showModal()} className={styles.rename} onClose={onClose}>
      <form
        method="dialog"
        onSubmit={(event) => {
          const title = `${new FormData(event.currentTarget).get('title')}`
          call('updateVideo', video.id, { title })
        }}
      >
        <label>
          Name
          <input name="title" defaultValue={video.title} maxLength={100} required />
        </label>
        <button type="submit" className="button primary">
          Rename
        </button>
      </form>
    </dialog>
  )
}
