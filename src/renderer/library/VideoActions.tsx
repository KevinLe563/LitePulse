import { Ellipsis, FolderSearch, Pencil, Star, Trash2 } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import type { Video } from '../../shared/library.ts'
import { confirm } from '../components/confirm.tsx'
import { showToast } from '../components/toasts.tsx'
import { count } from '../format.ts'
import { call } from '../state.tsx'
import styles from './VideoActions.module.css'

export function StarButton({ video: { id, starred } }: { video: Video }) {
  return (
    <button
      type="button"
      className={`button plain icon ${styles.star}`}
      aria-pressed={starred}
      aria-label="Star"
      title={starred ? 'Remove star' : 'Star to keep forever'}
      onClick={() => call('updateVideo', id, { starred: !starred })}
    >
      <Star size={16} fill={starred ? 'currentColor' : 'none'} />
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
        title="More"
        popoverTarget={id}
      >
        <Ellipsis size={17} />
      </button>
      <div ref={menu} id={id} popover="auto" className={styles.menu}>
        <button type="button" onClick={pick(() => setIsRenaming(true))}>
          <Pencil size={15} />
          Rename
        </button>
        <button type="button" onClick={pick(() => call('revealVideo', video.id))}>
          <FolderSearch size={15} />
          Show in folder
        </button>
        <button type="button" onClick={pick(() => deleteVideos([video]))}>
          <Trash2 size={15} />
          Delete
        </button>
      </div>
      {isRenaming && <RenameDialog video={video} onClose={() => setIsRenaming(false)} />}
    </>
  )
}

/** Deletes one or more videos of the same kind, unless the player says no. */
export async function deleteVideos(videos: Video[]): Promise<boolean> {
  if (videos.length > 1 && !(await confirm(describeDeletion(videos)))) return false

  const stuck: Video[] = []
  for (const video of videos) {
    await window.litepulse.call('deleteVideo', video.id, false).catch(() => stuck.push(video))
  }
  const moved = videos.filter((video) => !stuck.includes(video))
  if (moved.length > 0) showToast(`Moved ${nameOf(moved)} to the Recycle Bin`)
  if (stuck.length === 0) return true

  const them = stuck.length === 1 ? 'it' : 'them'
  const isSure = await confirm({
    title: 'Delete permanently?',
    text: `${nameOf(stuck)} can't go to the Recycle Bin, so you won't be able to get ${them} back.`,
    action: 'Delete',
  })
  if (isSure) for (const { id } of stuck) await call('deleteVideo', id, true)
  return isSure
}

function describeDeletion(videos: Video[]) {
  const starred = videos.filter((video) => video.starred).length
  const text = "They'll go to the Recycle Bin."
  return {
    title: `Delete ${nameOf(videos)}?`,
    text: starred > 0 ? `${text} ${starred} of them ${starred > 1 ? 'are' : 'is'} starred.` : text,
    action: 'Delete',
  }
}

/** Such as “Ace”, or 3 clips. */
function nameOf([first, ...others]: Video[]): string {
  return others.length === 0 ? `“${first.title}”` : count(others.length + 1, first.kind)
}

function RenameDialog({ video, onClose }: { video: Video; onClose: () => void }) {
  return (
    <dialog ref={(dialog) => dialog?.showModal()} aria-labelledby="rename-title" onClose={onClose}>
      <form
        method="dialog"
        onSubmit={(event) => {
          const title = `${new FormData(event.currentTarget).get('title')}`
          call('updateVideo', video.id, { title })
        }}
      >
        <h2 id="rename-title">Rename {video.kind}</h2>
        <input
          name="title"
          className={`text-field ${styles.name}`}
          aria-label="Name"
          defaultValue={video.title}
          maxLength={100}
          required
          onFocus={(event) => event.target.select()}
        />
        <div className="buttons">
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button primary">
            Rename
          </button>
        </div>
      </form>
    </dialog>
  )
}
