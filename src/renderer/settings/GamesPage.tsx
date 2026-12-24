import { ChevronRight, Search } from 'lucide-react'
import { useState } from 'react'
import { GAME_IDS, GAMES, type GameId } from '../../shared/games.ts'
import { GameIcon } from '../components/GameIcon.tsx'
import { formatDaysAgo, formatSize } from '../format.ts'
import { call, useAppState } from '../state.tsx'
import { Description, Group, Row } from './fields.tsx'
import { GameSettings } from './GameSettings.tsx'
import styles from './GamesPage.module.css'

/** How long ago a game can be played to count as recently played. In milliseconds. */
const RECENT = 30 * 24 * 60 * 60_000

/** All games that LitePulse supports. A downloaded one opens its settings. */
export function GamesPage() {
  const { settings } = useAppState()
  const [open, setOpen] = useState<GameId>()
  const own = open && settings.games[open]
  if (!open || !own) return <GameList onOpen={setOpen} />
  return <GameSettings game={open} settings={own} onClose={() => setOpen(undefined)} />
}

function GameList({ onOpen }: { onOpen: (game: GameId) => void }) {
  const { games, lastPlayed } = useAppState().settings
  const [search, setSearch] = useState('')

  const timeOf = (game: GameId) => lastPlayed[game] ?? 0
  const sorted = GAME_IDS.toSorted(
    (a, b) => timeOf(b) - timeOf(a) || GAMES[a].name.localeCompare(GAMES[b].name),
  )
  const downloaded = sorted.filter((game) => games[game])
  const isRecent = (game: GameId) => !games[game] && timeOf(game) > Date.now() - RECENT
  const recent = sorted.filter(isRecent)
  const others = sorted.filter((game) => !games[game] && !isRecent(game))
  const groups = [
    { title: 'Downloaded', games: downloaded },
    { title: 'Recently played', games: recent },
    { title: others.length === sorted.length ? 'All games' : 'More games', games: others },
  ]

  const isFound = (game: GameId) => {
    const { name, nickname = '' } = GAMES[game]
    return simplify(name + nickname).includes(simplify(search))
  }
  return (
    <>
      <label className={styles.search}>
        <Search size={16} />
        <input
          type="search"
          aria-label="Search games"
          placeholder="Search games"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>
      {downloaded.length === 0 && (
        <p className={styles.note}>Download the games you want LitePulse to record</p>
      )}
      {groups.map(({ title, games }) => {
        const found = games.filter(isFound)
        if (found.length === 0) return null
        return (
          <Group key={title} title={title}>
            {found.map((game) => (
              <GameRow key={game} game={game} onOpen={() => onOpen(game)} />
            ))}
          </Group>
        )
      })}
      {!sorted.some(isFound) && <p className={styles.note}>No games found</p>}
    </>
  )
}

/** "counterstrike2" for "Counter-Strike 2", because nobody types that exactly. */
function simplify(name: string): string {
  return name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}

function GameRow({ game, onOpen }: { game: GameId; onOpen: () => void }) {
  const { settings, downloads } = useAppState()
  const { name, isBeta, finds } = GAMES[game]
  const tag = isBeta ? 'Beta' : undefined
  const played = settings.lastPlayed[game]
  const hint = played ? `Last played ${formatDaysAgo(played)}` : `Finds ${finds}`
  const icon = <GameIcon game={game} />
  if (settings.games[game]) {
    return (
      <button type="button" className={styles.game} onClick={onOpen}>
        <Description icon={icon} title={name} tag={tag} hint={hint} />
        <ChevronRight size={17} />
      </button>
    )
  }

  const { size, percent } = downloads[game]
  return (
    <Row icon={icon} title={name} tag={tag} hint={hint}>
      <div className={styles.download}>
        <span className="quiet number">{formatSize(size)}</span>
        <button
          type="button"
          className="button"
          aria-label={`Download ${name}`}
          disabled={percent !== undefined}
          onClick={() => call('addGame', game)}
        >
          {percent === undefined ? 'Download' : `${percent}%`}
        </button>
      </div>
    </Row>
  )
}
