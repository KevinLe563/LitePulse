import { useState } from 'react'
import { GAME_IDS, GAMES, type GameId } from '../../shared/games.ts'
import type { Video } from '../../shared/library.ts'
import { Select } from '../components/Select.tsx'

type Filter = GameId | 'other' | 'all'

const FILTERS: Array<{ value: Filter; name: string }> = [
  ...GAME_IDS.map((game) => ({ value: game, name: GAMES[game].name })),
  { value: 'other', name: 'Other' },
]

/** Nobody knows the game of a video that was copied into the folder. */
const gameOf = (video: Video): Filter => video.game ?? 'other'

/** Returns a menu to choose a game, unless there is only one, and the videos of that game. */
export function useGameFilter(videos: Video[]) {
  const [game, setGame] = useState<Filter>('all')
  const games = FILTERS.filter(({ value }) => videos.some((video) => gameOf(video) === value))
  const canFilter = games.length > 1
  const isGone = !games.some(({ value }) => value === game)
  // After the last video of a game is deleted, the list has all games again.
  if (game !== 'all' && (isGone || !canFilter)) setGame('all')

  const menu = canFilter && (
    <Select
      label="Game"
      value={game}
      options={[{ value: 'all', name: 'All games' }, ...games]}
      onChange={setGame}
    />
  )
  return [menu, videos.filter((video) => game === 'all' || gameOf(video) === game)] as const
}
