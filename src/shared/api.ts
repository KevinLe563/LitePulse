import type { GameEvent } from './events.ts'
import type { GameId } from './games.ts'
import type { Segment, Video } from './library.ts'
import type { Montage, MontageRequest, Song } from './montage.ts'
import type { Settings } from './settings.ts'
import type { SoundApp } from './soundApps.ts'
import type {
  GameDownload,
  RecorderStatus,
  SoundInput,
  SoundProblem,
  UpdateStatus,
} from './status.ts'

/** Everything the window shows. It is sent again whenever something changes. */
export interface AppState {
  version: string
  update: UpdateStatus
  /** Not while a game is open, or a clip is being saved. */
  canUpdate: boolean
  /** The Microsoft Store updates the app, instead of the app itself. */
  isFromStore: boolean
  settings: Settings
  downloads: Record<GameId, GameDownload>
  /** Finished videos, newest first. */
  videos: Video[]
  /** The one that the player is working on. */
  montage: Montage
  recorder: RecorderStatus
  /** What can't be heard at the moment, or couldn't at the last try. */
  soundProblems: Partial<Record<SoundInput, SoundProblem>>
  /** Why nothing can be found in the game that was opened last. */
  highlightsProblem?: string
  /** Set when the folder with the videos can't be opened. */
  libraryProblem?: string
  /** Whether a screen is wider than 16:9. Some games leave its sides black. */
  hasWideScreen: boolean
  /** Another program already uses the clip hotkey. */
  isHotkeyTaken: boolean
  /** Left out until the app has found out what this computer can do. */
  encoder?: { name: string; isHardware: boolean }
}

/** What the window can ask the app to do. */
export interface Api {
  getState(): AppState
  updateSettings(changes: Partial<Settings>): void
  /** Lets the player pick another folder for the videos. */
  chooseFolder(): void
  openFolder(): void
  openLog(): void
  /** The apps that can be left out of recordings, or nothing if this Windows is too old. */
  listSoundApps(): SoundApp[] | undefined
  /** Opens the page of Windows' settings that says which apps can use the microphone. */
  openMicrophoneSettings(): void

  /** Downloads what is needed for a game, and records it from then on. */
  addGame(game: GameId): void
  /** The videos of the game stay. */
  removeGame(game: GameId): void

  /** Downloads a newer version, and tells whether there is one. */
  checkForUpdate(): boolean
  /** Restarts the app with the newer version. */
  installUpdate(): void

  updateVideo(id: string, changes: VideoChanges): void
  /** Moves the file to the Recycle Bin, or deletes it for good. */
  deleteVideo(id: string, isForGood: boolean): void
  /** Shows the file in Explorer. */
  revealVideo(id: string): void
  /** Lets the player drop the file into another program, such as a chat. */
  dragVideo(id: string): void

  /**
   * Copies the file, or a smaller one if it is too large for Discord, so that the player can
   * paste it. Returns whether that is done, or was cancelled. Only one is made at a time.
   */
  copyForDiscord(id: string): boolean
  cancelCopy(): void

  /** Makes a new clip from parts of a video. Returns its ID, or nothing if it was cancelled. */
  saveClip(request: ClipRequest): string | undefined
  /** Makes one video of several clips. Also returns its ID, or nothing. */
  saveMontage(request: MontageRequest): string | undefined
  cancelSave(): void

  /** Times the kills of clips to the picture, for cutting them to music. Returns their events. */
  timeKills(ids: string[]): Record<string, GameEvent[]>
  /** Remembers what the player has done so far. */
  updateMontage(montage: Montage): void
  /** Lets the player pick a song. Returns where it is, or nothing. */
  chooseSong(): string | undefined
  /** Gets a song ready to be played. Only works for songs that the player has picked. */
  loadSong(file: string): Song

  clipNow(): void
  stopRecording(): void
  resumeRecording(): void
}

export interface VideoChanges {
  title?: string
  starred?: boolean
}

export interface ClipRequest {
  videoId: string
  title: string
  parts: Segment[]
}

/** What the app tells the window without being asked. */
export interface Messages {
  state: AppState
  /** From 0 to 1, while a clip or montage is being saved. */
  saveProgress: number
  /** The same for a smaller copy of a video. */
  copyProgress: { id: string; progress: number }
  /** The player has just clipped this many seconds of a game. It takes a moment to save them. */
  clipped: number
  /** That clip is in the library now. */
  clipSaved: Video
}

/** The connection between the two, available in the window as `window.litepulse`. */
export interface Bridge {
  call<Name extends keyof Api>(
    name: Name,
    ...args: Parameters<Api[Name]>
  ): Promise<Awaited<ReturnType<Api[Name]>>>
  /** Returns a function to stop listening. */
  on<Name extends keyof Messages>(
    name: Name,
    listener: (message: Messages[Name]) => void,
  ): () => void
}

/** What the hidden window for the microphone can do, as `window.microphoneBridge`. */
export interface MicrophoneBridge {
  /**
   * Hands over stereo 16-bit sound at 48 kHz, with the time when it began, in seconds by
   * the clock of `performance.now()`.
   */
  send(pcm: ArrayBuffer, heardAt: number): void
  /** The microphone doesn't work. The window keeps trying. */
  reportProblem(details: string): void
}

/** The other side of `Bridge`: every call can take a while. */
export type ApiHandlers = {
  [Name in keyof Api]: (
    ...args: Parameters<Api[Name]>
  ) => ReturnType<Api[Name]> | Promise<ReturnType<Api[Name]>>
}
