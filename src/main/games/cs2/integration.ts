import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Where the game sends its messages, on the player's own computer. */
export const PORT = 29730

/**
 * Counter-Strike 2 tells other programs what happens in it, if they put a file like this one
 * into its folder. It says what they want to know. This is an official feature:
 * https://developer.valvesoftware.com/wiki/Counter-Strike:_Global_Offensive_Game_State_Integration
 *
 * The times are in seconds. A message goes out as soon as there is news, but never more often
 * than 20 times a second.
 */
const CONFIG = `"LitePulse"
{
	"uri" "http://127.0.0.1:${PORT}"
	"timeout" "5.0"
	"buffer" "0.0"
	"throttle" "0.05"
	"heartbeat" "10.0"
	"data"
	{
		"provider" "1"
		"map" "1"
		"player_id" "1"
		"player_state" "1"
		"player_match_stats" "1"
	}
}
`

const pathIn = (folder: string) =>
  join(folder, 'game', 'csgo', 'cfg', 'gamestate_integration_litepulse.cfg')

/** Returns whether that is news to the game, which only looks for these files when it starts. */
export async function connect(folder: string): Promise<boolean> {
  const path = pathIn(folder)
  const found = await readFile(path, 'utf8').catch(() => undefined)
  if (found === CONFIG) return false
  await writeFile(path, CONFIG)
  return true
}

export async function disconnect(folder: string): Promise<void> {
  await rm(pathIn(folder), { force: true })
}
