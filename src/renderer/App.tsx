import { Activity, useEffect, useState } from 'react'
import type { Video } from '../shared/library.ts'
import { MAX_PARTS, type Montage } from '../shared/montage.ts'
import styles from './App.module.css'
import { showToast } from './components/toasts.tsx'
import { EditorPage } from './editor/EditorPage.tsx'
import { LibraryPage } from './library/LibraryPage.tsx'
import { MontagePage, TOO_MANY } from './montage/MontagePage.tsx'
import { type Page, Rail } from './Rail.tsx'
import { SettingsPage } from './settings/SettingsPage.tsx'
import { useAppState } from './state.tsx'
import { Version } from './Version.tsx'

export function App() {
  const { videos, montage } = useAppState()
  const [page, setPage] = useState<Page>('clips')
  const [openId, setOpenId] = useState<string>()
  const openVideo = videos.find((video) => video.id === openId)
  /** What was in the montage when the player started or went on with it. */
  const [builder, setBuilder] = useState<Montage>()
  const openBuilder = (clips: Video[] = []) => {
    const parts = montage.parts.filter(({ videoId }) => videos.some(({ id }) => id === videoId))
    for (const { id, duration } of clips) {
      const isNew = !parts.some(({ videoId }) => videoId === id)
      if (isNew) parts.push({ videoId: id, start: 0, end: duration })
    }
    if (parts.length > MAX_PARTS) showToast(TOO_MANY)
    else setBuilder({ ...montage, parts })
  }
  useEffect(
    () =>
      window.litepulse.on('clipSaved', ({ id, title }) =>
        showToast(`Saved “${title}”`, { label: 'Open', run: () => setOpenId(id) }),
      ),
    [],
  )

  return (
    <>
      <div className={styles.titleBar} />
      {openVideo && (
        <EditorPage
          key={openVideo.id}
          video={openVideo}
          onOpen={setOpenId}
          onClose={() => setOpenId(undefined)}
        />
      )}
      {/* Hidden instead of removed, so that everything is still at the same place afterwards. */}
      <Activity mode={openVideo ? 'hidden' : 'visible'}>
        {builder && (
          <MontagePage initial={builder} onOpen={setOpenId} onClose={() => setBuilder(undefined)} />
        )}
        <Activity mode={builder ? 'hidden' : 'visible'}>
          <div className={styles.layout}>
            <Rail page={page} onNavigate={setPage} />
            <main key={page} className={styles.page}>
              {page === 'settings' ? (
                <SettingsPage />
              ) : (
                <LibraryPage
                  kind={page}
                  onOpen={setOpenId}
                  onChooseGames={() => setPage('settings')}
                  onOpenBuilder={openBuilder}
                />
              )}
            </main>
            <Version />
          </div>
        </Activity>
      </Activity>
    </>
  )
}
