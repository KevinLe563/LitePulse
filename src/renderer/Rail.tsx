import { Clapperboard, Gamepad2, Settings2 } from 'lucide-react'
import logo from '../../resources/icon.svg'
import { totalSize } from '../shared/storage.ts'
import { formatSize } from './format.ts'
import styles from './Rail.module.css'
import { RecorderCard } from './RecorderCard.tsx'
import { useAppState } from './state.tsx'

export type Page = 'clips' | 'recordings' | 'settings'

interface RailProps {
  page: Page
  onNavigate: (page: Page) => void
}

export function Rail({ page, onNavigate }: RailProps) {
  const { videos } = useAppState()
  const clips = videos.filter((video) => video.kind === 'clip').length
  const items = [
    { name: 'clips', label: 'Clips', icon: Clapperboard, amount: clips },
    { name: 'recordings', label: 'Recordings', icon: Gamepad2, amount: videos.length - clips },
    { name: 'settings', label: 'Settings', icon: Settings2, amount: undefined },
  ] as const

  return (
    <div className={styles.rail}>
      <div className={styles.brand}>
        <img src={logo} alt="" width={24} height={24} />
        LitePulse
      </div>
      <nav className={styles.nav}>
        {items.map(({ name, label, icon: Icon, amount }) => (
          <button
            key={name}
            type="button"
            aria-current={name === page ? 'page' : undefined}
            onClick={() => onNavigate(name)}
          >
            <Icon size={18} />
            {label}
            <span className={`${styles.amount} number`}>{amount}</span>
          </button>
        ))}
      </nav>
      <RecorderCard />
      <StorageMeter />
    </div>
  )
}

/** How full the library is, and how much of that is starred and will never be cleared up. */
function StorageMeter() {
  const { videos, settings } = useAppState()
  const cap = settings.storageCapGB * 1024 ** 3
  const starred = totalSize(videos.filter((video) => video.starred))
  const others = totalSize(videos) - starred
  const share = (size: number) => ({ width: `${Math.min(100, (100 * size) / cap)}%` })

  return (
    <div className={styles.storage}>
      <div className={styles.meter}>
        <div className={styles.starred} style={share(starred)} />
        <div className={styles.others} style={share(others)} />
      </div>
      <p className="number">
        {formatSize(starred + others)} <span className="quiet">of {settings.storageCapGB} GB</span>
      </p>
      {starred > 0.8 * cap && (
        <p className={styles.warning}>
          Starred videos leave little room, so new ones won't stay long. Raise the cap or remove
          some stars.
        </p>
      )}
    </div>
  )
}
