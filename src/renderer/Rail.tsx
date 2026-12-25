import { Clapperboard, Film, Layers, type LucideIcon, Settings2 } from 'lucide-react'
import logo from '../../resources/icon.svg'
import type { Video } from '../shared/library.ts'
import { GIGABYTE, totalSize } from '../shared/storage.ts'
import { BetaTag } from './components/BetaTag.tsx'
import { formatSize } from './format.ts'
import styles from './Rail.module.css'
import { Recorder } from './Recorder.tsx'
import { useAppState } from './state.tsx'

export type Page = 'clips' | 'recordings' | 'montages' | 'settings'

interface NavItem {
  name: Page
  label: string
  icon: LucideIcon
  amount?: number
  /** Whether it is still being worked on. */
  isBeta?: boolean
}

interface RailProps {
  page: Page
  onNavigate: (page: Page) => void
}

export function Rail({ page, onNavigate }: RailProps) {
  const { videos } = useAppState()
  const amountOf = (kind: Video['kind']) => videos.filter((video) => video.kind === kind).length
  const items: NavItem[] = [
    { name: 'clips', label: 'Clips', icon: Clapperboard, amount: amountOf('clip') },
    { name: 'recordings', label: 'Recordings', icon: Film, amount: amountOf('recording') },
    {
      name: 'montages',
      label: 'Montages',
      icon: Layers,
      amount: amountOf('montage'),
      isBeta: true,
    },
    { name: 'settings', label: 'Settings', icon: Settings2 },
  ]

  return (
    <div className={styles.rail}>
      <div className={styles.brand}>
        <img src={logo} alt="" width={22} height={22} />
        LitePulse
      </div>
      <nav className={styles.nav}>
        {items.map(({ name, label, icon: Icon, amount, isBeta }) => (
          <button
            key={name}
            type="button"
            aria-current={name === page ? 'page' : undefined}
            onClick={() => onNavigate(name)}
          >
            <Icon size={17} />
            {label}
            {isBeta && <BetaTag />}
            <span className={`${styles.amount} number`}>{amount}</span>
          </button>
        ))}
      </nav>
      <Recorder />
      <StorageMeter />
    </div>
  )
}

/** How full the library is, and how much of that is starred and will never be cleared up. */
function StorageMeter() {
  const { videos, settings } = useAppState()
  const cap = settings.storageCapGB * GIGABYTE
  const starred = totalSize(videos.filter((video) => video.starred))
  const others = totalSize(videos) - starred
  const share = (size: number) => ({ width: `${Math.min(100, (100 * size) / cap)}%` })

  return (
    <div className={styles.storage}>
      <div className={styles.meter}>
        <div className={styles.starred} style={share(starred)} />
        <div className={styles.others} style={share(others)} />
      </div>
      <p className="quiet number">
        {formatSize(starred + others)} of {settings.storageCapGB} GB used
      </p>
      {starred > 0.8 * cap && (
        <p>Starred videos take up most of your space. Unstar some or raise the limit.</p>
      )}
    </div>
  )
}
