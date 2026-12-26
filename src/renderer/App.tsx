import { Activity, useEffect, useState } from 'react'
import styles from './App.module.css'
import { showToast } from './components/toasts.tsx'
import { EditorPage } from './editor/EditorPage.tsx'
import { LibraryPage } from './library/LibraryPage.tsx'
import { type Page, Rail } from './Rail.tsx'
import { SettingsPage } from './settings/SettingsPage.tsx'
import { useAppState } from './state.tsx'
import { Version } from './Version.tsx'

export function App() {
  const { videos } = useAppState()
  const [page, setPage] = useState<Page>('clips')
  const [openId, setOpenId] = useState<string>()
  const openVideo = videos.find((video) => video.id === openId)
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
              />
            )}
          </main>
          <Version />
        </div>
      </Activity>
    </>
  )
}
