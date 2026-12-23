import { useState } from 'react'
import { GamesPage } from './GamesPage.tsx'
import { GeneralSettings } from './GeneralSettings.tsx'
import { HotkeySettings } from './HotkeySettings.tsx'
import styles from './SettingsPage.module.css'
import { StorageSettings } from './StorageSettings.tsx'
import { VideoSettings } from './VideoSettings.tsx'

/** Whatever isn't about one game counts for all of them. */
const PAGES = [
  { title: 'Games', Page: GamesPage },
  { title: 'General', Page: GeneralSettings },
  { title: 'Video & audio', Page: VideoSettings },
  { title: 'Storage', Page: StorageSettings },
  { title: 'Hotkey', Page: HotkeySettings },
]

export function SettingsPage() {
  const [current, setCurrent] = useState(PAGES[0])
  // Every click starts a page anew. So a click on "Games" also leads back from a game.
  const [clicks, setClicks] = useState(0)
  const open = (page: typeof current) => {
    setCurrent(page)
    setClicks(clicks + 1)
  }
  const { title, Page } = current
  return (
    <>
      <h1>Settings</h1>
      <div className={styles.settings}>
        <nav className={styles.nav} aria-label="Settings">
          {PAGES.map((page) => (
            <button
              key={page.title}
              type="button"
              aria-current={page === current ? 'page' : undefined}
              onClick={() => open(page)}
            >
              {page.title}
            </button>
          ))}
        </nav>
        <section key={clicks} aria-label={title}>
          <Page />
        </section>
      </div>
    </>
  )
}
