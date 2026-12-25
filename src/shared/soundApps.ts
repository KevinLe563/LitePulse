/** An app that plays sound. */
export interface SoundApp {
  /** The name of its program in lower case, without the ending. */
  id: string
  name: string
}

/** Names that differ from the one of the program. */
const NAMES: Record<string, string> = {
  applemusic: 'Apple Music',
  chrome: 'Chrome',
  discordcanary: 'Discord Canary',
  discordptb: 'Discord PTB',
  epicgameslauncher: 'Epic Games',
  itunes: 'iTunes',
  'microsoft.media.player': 'Media Player',
  'ms-teams': 'Teams',
  msedge: 'Edge',
  obs64: 'OBS',
  steamwebhelper: 'Steam',
  ts3client_win64: 'TeamSpeak',
  vlc: 'VLC',
  wmplayer: 'Media Player',
  'youtube music': 'YouTube Music',
}

export function appIdOf(program = ''): string {
  return program.toLowerCase().replace(/\.exe$/, '')
}

export function soundApp(id: string): SoundApp {
  return { id, name: NAMES[id] ?? id.charAt(0).toUpperCase() + id.slice(1) }
}
