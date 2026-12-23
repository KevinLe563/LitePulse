import { useState } from 'react'
import { GAME_IDS, GAMES } from '../../shared/games.ts'
import { GameSettings } from './GameSettings.tsx'
import { GeneralSettings } from './GeneralSettings.tsx'
import { HotkeySettings } from './HotkeySettings.tsx'
import styles from './SettingsPage.module.css'
import { StorageSettings } from './StorageSettings.tsx'
import { VideoSettings } from './VideoSettings.tsx'

/** Every game has a page of its own. The other pages count for all games. */
const GROUPS = [
  {
    name: 'Games',
    pages: GAME_IDS.map((game) => ({
      title: GAMES[game].name,
      content: <GameSettings game={game} />,
    })),
  },
  {
    name: 'App',
    pages: [
      { title: 'General', content: <GeneralSettings /> },
      { title: 'Video & audio', content: <VideoSettings /> },
      { title: 'Storage', content: <StorageSettings /> },
      { title: 'Hotkey', content: <HotkeySettings /> },
    ],
  },
]

export function SettingsPage() {
  const [page, setPage] = useState(GROUPS[0].pages[0])
  return (
    <>
      <h1>Settings</h1>
      <div className={styles.settings}>
        <nav className={styles.nav} aria-label="Settings">
          {GROUPS.map(({ name, pages }) => (
            <div key={name}>
              <h3>{name}</h3>
              {pages.map((item) => (
                <button
                  key={item.title}
                  type="button"
                  aria-current={item === page ? 'page' : undefined}
                  onClick={() => setPage(item)}
                >
                  {item.title}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <section aria-label={page.title}>{page.content}</section>
      </div>
    </>
  )
}
