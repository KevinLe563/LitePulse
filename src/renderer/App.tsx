import { Activity, useState } from 'react'
import styles from './App.module.css'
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
      {/* Hidden instead of removed, so that the list is still at the same place afterwards. */}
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
