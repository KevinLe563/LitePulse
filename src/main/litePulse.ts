import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import packFiles from 'virtual:game-packs'
import {
  app,
  type BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Notification,
  nativeImage,
  nativeTheme,
  net,
  screen,
  shell,
} from 'electron'
import icon from '../../resources/icon.png?asset'
import type { ApiHandlers, AppState, Messages } from '../shared/api.ts'
import type { GameEvent } from '../shared/events.ts'
import { GAME_IDS, GAMES, type GameId } from '../shared/games.ts'
import type { Video } from '../shared/library.ts'
import { type Montage, montageSchema, type Song } from '../shared/montage.ts'
import { DEFAULT_GAME_SETTINGS, type Settings, settingsSchema } from '../shared/settings.ts'
import type { SoundInput, SoundProblem } from '../shared/status.ts'
import { storageRules } from '../shared/storage.ts'
import { ENCODER_NAMES, type Encoder, findEncoder, SOFTWARE_ENCODER } from './ffmpeg/encoders.ts'
import { Ffmpeg } from './ffmpeg/ffmpeg.ts'
import { ffmpegPath } from './ffmpeg/path.ts'
import { findScaler, type Scaler } from './ffmpeg/scalers.ts'
import { EMPTY_PACK, type GamePack } from './games/detector.ts'
import { GamePacks } from './games/packs.ts'
import { Copies, TooLongError } from './library/copies.ts'
import { Library } from './library/library.ts'
import { type SaveTools, saveClip } from './library/saveClip.ts'
import { saveMontage } from './library/saveMontage.ts'
import { Songs } from './library/songs.ts'
import { timeKills } from './library/timeKills.ts'
import { LOG_FILE, log } from './log.ts'
import { serveMedia } from './media.ts'
import { openMainWindow, openOverlay, paintWindow } from './pages.ts'
import { chooseSource } from './recording/chooseSource.ts'
import type { SoundDevices } from './recording/computerSound.ts'
import type { RecordingResult } from './recording/liveRecording.ts'
import { listenToMicrophone } from './recording/microphone.ts'
import type { SoundSource } from './recording/recorder.ts'
import { RecordingService } from './recording/recordingService.ts'
import type { FindGames, GameWindow } from './recording/runningGame.ts'
import { createSoundSource } from './recording/soundCapture.ts'
import { setStartWithWindows, startsWithWindows } from './startup.ts'
import { Store } from './store.ts'
import { createTestGame } from './testGame.ts'
import { TrayIcon } from './tray.ts'
import { releaseAddress, shouldReopen, Updater } from './updater.ts'
import type { ReadAppIcon } from './windows/appIcons.ts'
import type { InstalledGames } from './windows/installedGames.ts'
import { isFromStore } from './windows/store.ts'

const UPDATE_INTERVAL = 60 * 60_000
/** There may be no network yet when Windows has just started. */
const FIRST_UPDATE = 20_000
/** Asking for a clip again this soon doesn't make another one. In milliseconds. */
const CLIP_PAUSE = 1000
/** How long the player gets to answer when Windows asks about the microphone. */
const MICROPHONE_TIMEOUT = 60_000
const SONG_TYPES = ['mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'opus', 'wma']

export interface WindowsParts {
  findGames: FindGames
  installedGames: InstalledGames
  /** Puts a file on the clipboard. The window is the one that does it. */
  copyFile: (file: string, window: Buffer) => Promise<void>
  soundDevices?: SoundDevices
  readAppIcon?: ReadAppIcon
  playChime?: () => void
}

/** Ties the parts of the app together. */
export class LitePulse {
  private readonly settings: Store<Settings>
  private readonly montage = new Store<Montage>(
    join(app.getPath('userData'), 'montage.json'),
    montageSchema,
  )
  private readonly packs = new GamePacks({
    folder: join(app.getPath('userData'), 'games'),
    files: packFiles,
    source: releaseAddress,
    fetch: (address, options) => net.fetch(address, options),
    onProgress: () => this.publish(),
  })
  private readonly ffmpeg = new Ffmpeg(ffmpegPath())
  private readonly songs = new Songs(join(app.getPath('userData'), 'songs'), this.ffmpeg)
  private readonly copies = new Copies(join(app.getPath('userData'), 'copies'), this.ffmpeg)
  /** The window can't ask for any other files. */
  /** Clips whose kills are being timed right now, and the last one of them. */
  private readonly timing = new Map<string, Promise<GameEvent[]>>()
  private lastTiming: Promise<unknown> = Promise.resolve()
  private readonly chosenSongs = new Set([this.montage.get().music?.file])
  private readonly service: RecordingService
  private readonly updater = new Updater(() => this.publish())
  private readonly tray: TrayIcon
  private readonly installedGames: InstalledGames
  private readonly soundDevices: SoundDevices | undefined
  private readonly readAppIcon: ReadAppIcon | undefined
  private readonly copyFile: WindowsParts['copyFile']
  private readonly playChime: (() => void) | undefined
  private readonly scalerSearch: Promise<Scaler>
  private readonly encoderSearch: Promise<Encoder>
  private encoder: Encoder | undefined
  private library!: Library
  /** Resolves when the library can be used. */
  private opening!: Promise<void>
  private libraryProblem: string | undefined
  private window: BrowserWindow | undefined
  private notification: Notification | undefined
  private soundProblems: AppState['soundProblems'] = {}
  private highlightsProblem: string | undefined
  private isHotkeyTaken = false
  private clipAskedAt = 0
  private isPublishing = false
  private saving: AbortController | undefined
  private copying: AbortController | undefined

  constructor(parts: WindowsParts) {
    const { findGames, installedGames, copyFile, soundDevices, readAppIcon, playChime } = parts
    this.soundDevices = soundDevices
    this.readAppIcon = readAppIcon
    this.playChime = playChime
    this.copyFile = copyFile
    this.settings = new Store(join(app.getPath('userData'), 'settings.json'), settingsSchema, {
      libraryFolder: join(findVideosFolder(), 'LitePulse'),
    })

    const { LITEPULSE_TEST_GAME } = process.env
    const testGame = !app.isPackaged && LITEPULSE_TEST_GAME && createTestGame(LITEPULSE_TEST_GAME)
    const { findFolder } = testGame || installedGames
    this.installedGames = { ...installedGames, findFolder }

    this.scalerSearch = findScaler(this.ffmpeg).then((scaler) => {
      log(`Scaler: ${scaler}`)
      return scaler
    })
    this.encoderSearch = findEncoder(this.ffmpeg).then((encoder) => {
      this.encoder = encoder
      log(`Encoder: ${encoder.codec} (${encoder.input})`)
      this.publish()
      return encoder
    })
    this.service = new RecordingService({
      findGames,
      chooseSource,
      ...testGame,
      settings: () => this.settings.get(),
      loadPack: (game) => this.loadPack(game),
      tools: () => this.recordingTools(),
      chooseSound: (gameProcess) => this.chooseSound(gameProcess),
      onStatus: () => this.publish(),
      onLaunched: (game) => this.notePlaying(game),
      onStarted: (game, window) => this.greet(game, window),
      onClipSaved: (clip) => this.send('clipSaved', clip),
      onFinished: (result) => this.announce(result),
      onBlind: (game, error) =>
        this.noteBlind(`Can't find highlights in ${GAMES[game].name}`, error),
      onProblem: (message, details) => this.warn(message, details),
    })
    this.tray = new TrayIcon({
      open: () => this.openWindow(),
      clip: () => this.clipNow(),
      stop: () => this.service.stopRecording(),
      resume: () => this.service.resumeRecording(),
      quit: () => app.quit(),
    })
  }

  /** @param args What the app was started with. */
  start(args: string[]): void {
    void this.settings.update({})
    void this.followWindows()
    this.openLibrary()
    const { songs, readAppIcon } = this
    const { readIcon } = this.installedGames
    serveMedia({ library: () => this.library, songs, readIcon, readAppIcon })
    this.handleCalls()
    nativeTheme.on('updated', () => this.window && paintWindow(this.window))
    this.applySettings()
    this.service.start()
    void this.updatePacks()
    void this.copies.clear().catch((error) => log("Couldn't delete old copies.", error))
    this.publish()

    // The installer starts the app like this after an update.
    const isUpdated = args.includes('--updated')
    if (isUpdated ? shouldReopen() : !args.includes('--hidden')) this.openWindow()
    // An update that doesn't work must not be installed over and over.
    if (!isUpdated) setTimeout(() => this.update(), FIRST_UPDATE)
    setInterval(() => {
      void this.update()
      void this.updatePacks()
    }, UPDATE_INTERVAL)
  }

  async shutDown(): Promise<void> {
    globalShortcut.unregisterAll()
    await this.service.shutDown()
    // The last changes can still be on their way to the disk.
    await Promise.all([this.settings.whenSaved(), this.montage.whenSaved()])
  }

  openWindow(): void {
    if (this.window) {
      if (this.window.isMinimized()) this.window.restore()
      this.window.focus()
      return
    }
    void this.followWindows()
    void this.update()
    this.window = openMainWindow(icon)
    // The player may come back from the settings of Windows.
    this.window.on('focus', () => {
      if (this.soundProblems.microphone && !this.service.isBusy) this.tryMicrophone()
    })
    // A closed window uses no memory, which matters while a game is running.
    this.window.on('closed', () => {
      this.window = undefined
    })
  }

  private get state(): AppState {
    const { encoder, highlightsProblem, isHotkeyTaken, libraryProblem, soundProblems } = this
    return {
      version: app.getVersion(),
      update: this.updater.status,
      canUpdate: this.canUpdate,
      isFromStore,
      settings: this.settings.get(),
      downloads: this.packs.status,
      videos: this.library.list().filter((video) => !video.unfinished),
      montage: this.montage.get(),
      recorder: this.service.status,
      soundProblems,
      highlightsProblem,
      libraryProblem,
      isHotkeyTaken,
      hasWideScreen: screen.getAllDisplays().some(({ size }) => size.width / size.height > 1.8),
      encoder: encoder && {
        name: ENCODER_NAMES[encoder.codec],
        isHardware: encoder !== SOFTWARE_ENCODER,
      },
    }
  }

  /** Shows the latest state. Changes that follow each other quickly are sent together. */
  private publish(): void {
    if (this.isPublishing) return
    this.isPublishing = true
    setTimeout(() => {
      this.isPublishing = false
      this.tray.update(this.service.status)
      this.send('state', this.state)
    }, 50)
  }

  private send<Name extends keyof Messages>(name: Name, message: Messages[Name]): void {
    this.window?.webContents.send(name, message)
  }

  private openLibrary(): void {
    const library = new Library({
      folder: this.settings.get().libraryFolder,
      ffmpeg: this.ffmpeg,
      rules: () => storageRules(this.settings.get()),
      onChange: () => this.publish(),
    })
    this.library = library
    this.opening = library.load()
    this.opening.then(
      () => {
        this.libraryProblem = undefined
        library.mend().catch((error) => log('Mending the library failed.', error))
      },
      (error) => {
        this.libraryProblem = `Can't open ${library.folder}`
        log(this.libraryProblem, error)
        this.publish()
      },
    )
  }

  private async recordingTools() {
    // A drive that was missing before may be back.
    if (this.libraryProblem) this.openLibrary()
    await this.opening
    return {
      ffmpeg: this.ffmpeg,
      scaler: await this.scalerSearch,
      encoder: await this.encoderSearch,
      library: this.library,
      log,
    }
  }

  /** Tells the player once in every recording when something can't be heard. */
  private chooseSound(gameProcess: number): SoundSource | undefined {
    this.soundProblems = {}
    return createSoundSource({
      settings: this.settings.get(),
      devices: this.soundDevices,
      gameProcess,
      choice: () => {
        const { recordGameSound, leftOutApps } = this.settings.get()
        return { hearsGame: recordGameSound, leftOut: leftOutApps }
      },
      onProblem: (input, problem) => {
        const isNew = this.noteSound(input, problem)
        if (isNew && problem) this.notify('LitePulse', problem.message)
      },
    })
  }

  /** Remembers whether something can be heard, and tells whether that is news. */
  private noteSound(input: SoundInput, problem?: SoundProblem): boolean {
    if (this.soundProblems[input]?.message === problem?.message) return false
    this.soundProblems = { ...this.soundProblems, [input]: problem }
    this.publish()
    return true
  }

  /**
   * Listens to the microphone for a moment. The first time, Windows may ask the player for
   * permission. That should happen now, and not in the middle of a game.
   */
  private tryMicrophone(): void {
    const end = () => {
      clearTimeout(timer)
      stop()
    }
    const timer = setTimeout(end, MICROPHONE_TIMEOUT)
    const stop = listenToMicrophone(
      () => {},
      (problem) => {
        this.noteSound('microphone', problem)
        end()
      },
    )
  }

  private applySettings(): void {
    const { clipHotkey, theme } = this.settings.get()
    nativeTheme.themeSource = theme
    globalShortcut.unregisterAll()
    try {
      const register = () => globalShortcut.register(clipHotkey, () => this.clipNow())
      this.isHotkeyTaken = clipHotkey !== '' && !register()
    } catch {
      this.isHotkeyTaken = true
    }
  }

  /**
   * Makes Windows start LitePulse from the first time it runs. After that, whoever turns
   * this off in Windows also turns it off here, instead of having to do it every day.
   */
  private async followWindows(): Promise<void> {
    if (!app.isPackaged) return
    try {
      const isOn = await startsWithWindows()
      const { startWithWindows } = this.settings.get()
      if (isOn === undefined) await setStartWithWindows(startWithWindows)
      else if (isOn !== startWithWindows) {
        await this.settings.update({ startWithWindows: isOn })
        this.publish()
      }
    } catch (error) {
      log("Couldn't ask Windows whether it starts LitePulse.", error)
    }
  }

  private async changeStart(startWithWindows: boolean): Promise<void> {
    if (!app.isPackaged || (await setStartWithWindows(startWithWindows))) return
    await this.settings.update({ startWithWindows: false })
    this.publish()
    void shell.openExternal('ms-settings:startupapps')
    throw new Error('Turn on LitePulse in the settings of Windows')
  }

  /**
   * Downloads a new version if there is one. It is only installed while nobody uses the app.
   * As long as the window is open, there is a button for it instead.
   */
  private async update(): Promise<void> {
    if (!this.settings.get().autoUpdate || !this.canUpdate) return
    const isReady = await this.updater.check().catch(() => false)
    if (isReady && !this.window) await this.installUpdate()
  }

  private async installUpdate(): Promise<void> {
    if (!this.canUpdate) return
    // The installer doesn't wait long for the app to close.
    await this.shutDown()
    this.updater.install({ isWindowOpen: this.window !== undefined })
  }

  private async addGame(game: GameId): Promise<void> {
    const { name } = GAMES[game]
    try {
      await this.packs.download(game)
    } catch (error) {
      log(`Downloading ${name} failed.`, error)
      throw new Error(`Couldn't download ${name}. Check your connection.`)
    }
    const { games } = this.settings.get()
    await this.updateSettings({
      games: { ...games, [game]: games[game] ?? DEFAULT_GAME_SETTINGS[game] },
    })
    log(`Added ${name}`)
    await this.connect(game)
  }

  private async removeGame(game: GameId): Promise<void> {
    await this.disconnect(game)
    await this.updateSettings({ games: { ...this.settings.get().games, [game]: undefined } })
    await this.updatePacks()
    log(`Removed ${GAMES[game].name}`)
  }

  /** Gets what the player's games need. That changes with some of the updates of the app. */
  private async updatePacks(): Promise<void> {
    const { games } = this.settings.get()
    const own = GAME_IDS.filter((game) => games[game])
    try {
      await this.packs.keepOnly(own)
    } catch (error) {
      log("Couldn't get everything for the games.", error)
    }
    for (const game of own) await this.connect(game)
  }

  /** Makes sure that a game will tell what happens in it, if it has to be asked for that. */
  private async connect(game: GameId): Promise<void> {
    const { name } = GAMES[game]
    const isOpen = this.service.isOpen(game)
    // The player hears about a missing pack once the game is being recorded.
    const { connect } = await this.packs.load(game).catch(() => EMPTY_PACK)
    const folder = connect && this.installedGames.findFolder(game)
    if (!connect || (!folder && !isOpen)) return
    try {
      if (!folder) throw new Error("Steam doesn't know where it is.")
      if (!(await connect(folder))) return
      log(`Connected to ${name}`)
      if (isOpen) this.noteBlind(`Restart ${name} so LitePulse can find highlights`)
    } catch (error) {
      if (isOpen) this.noteBlind(`Can't find highlights in ${name}`, error)
      else log(`Couldn't connect to ${name}.`, error)
    }
  }

  private async disconnect(game: GameId): Promise<void> {
    try {
      const { disconnect } = await this.packs.load(game)
      const folder = disconnect && this.installedGames.findFolder(game)
      if (folder) await disconnect(folder)
    } catch (error) {
      log(`Couldn't disconnect from ${GAMES[game].name}.`, error)
    }
  }

  /** A game is still worth recording when there is no way to tell what happens in it. */
  private async loadPack(game: GameId): Promise<GamePack> {
    try {
      return await this.packs.load(game)
    } catch (error) {
      const { name } = GAMES[game]
      this.noteBlind(`Can't find highlights in ${name}. Check your connection.`, error)
      return EMPTY_PACK
    }
  }

  /** Tells the player why there won't be any highlights from the game that is open. */
  private noteBlind(problem: string, details?: unknown): void {
    if (this.highlightsProblem === problem) return
    this.highlightsProblem = problem
    this.publish()
    this.warn(problem, details)
  }

  private notePlaying(game: GameId): void {
    const { lastPlayed, games } = this.settings.get()
    this.highlightsProblem = undefined
    if (games[game]) void this.connect(game)
    void this.settings.update({ lastPlayed: { ...lastPlayed, [game]: Date.now() } })
    this.publish()
  }

  /** A download could slow down a game, and closing the app would interrupt the rest. */
  private get canUpdate(): boolean {
    return !isFromStore && !this.service.isBusy && !this.saving && !this.copying
  }

  /** Clips what just happened. The player hears and sees at once that it worked. */
  private clipNow(): void {
    // Windows repeats a key for as long as the player holds it down.
    const isRepeated = Date.now() - this.clipAskedAt < CLIP_PAUSE
    this.clipAskedAt = Date.now()
    const clip = isRepeated ? undefined : this.service.clipNow()
    if (!clip) return
    const { playSounds, showOverlay } = this.settings.get()
    const seconds = Math.ceil(clip.seconds)
    this.send('clipped', seconds)
    try {
      if (playSounds) this.playChime?.()
    } catch (error) {
      // There may be no speakers.
      log("Couldn't play the sound for a clip.", error)
    }
    // The window shows it too, and nobody needs to see it twice.
    if (!showOverlay || this.window?.isFocused()) return
    openOverlay(clip.window.screen, GAMES[clip.game], { clipped: `${seconds}` })
  }

  private handleCalls(): void {
    const handlers = this.apiHandlers()
    ipcMain.handle('call', (event, name: string, ...args: unknown[]) => {
      if (event.sender !== this.window?.webContents || !Object.hasOwn(handlers, name)) {
        throw new Error(`Unknown call: ${name}`)
      }
      const handler = handlers[name as keyof ApiHandlers] as (...args: unknown[]) => unknown
      return handler(...args)
    })
  }

  private apiHandlers(): ApiHandlers {
    return {
      getState: () => this.state,
      updateSettings: (changes) => this.updateSettings(changes),
      chooseFolder: () => this.chooseFolder(),
      openFolder: async () => void (await shell.openPath(this.library.folder)),
      openLog: () => shell.showItemInFolder(LOG_FILE),
      listSoundApps: () => this.soundDevices?.listApps(this.settings.get().leftOutApps),
      openMicrophoneSettings: () => shell.openExternal('ms-settings:privacy-microphone'),

      addGame: (game) => this.addGame(game),
      removeGame: (game) => this.removeGame(game),

      checkForUpdate: () => this.updater.check(),
      installUpdate: () => this.installUpdate(),

      updateVideo: (id, { title, starred }) =>
        this.library.update(id, {
          ...(title?.trim() && { title: title.trim() }),
          ...(starred !== undefined && { starred }),
        }),
      deleteVideo: (id, isForGood) =>
        this.library.remove(id, isForGood ? undefined : (path) => shell.trashItem(path)),
      revealVideo: (id) => {
        const video = this.library.get(id)
        if (video) shell.showItemInFolder(this.library.pathOf(video))
      },

      dragVideo: (id) => {
        const video = this.library.get(id)
        const picture = nativeImage.createFromPath(this.library.picturePathOf(id))
        if (!video || picture.isEmpty()) return
        const file = this.library.pathOf(video)
        this.window?.webContents.startDrag({ file, icon: picture.resize({ width: 160 }) })
      },

      copyForDiscord: (id) => this.copyForDiscord(id),
      cancelCopy: () => this.copying?.abort(),

      saveClip: (request) => this.save('clip', (tools) => saveClip(request, tools)),
      saveMontage: (request) => {
        this.checkSong(request.music?.file)
        return this.save('montage', (tools) => saveMontage(request, tools))
      },
      cancelSave: () => this.saving?.abort(),
      timeKills: (ids) => this.timeKills(ids),

      updateMontage: async (montage) => {
        this.checkSong(montage.music?.file)
        const nothing = { music: undefined, pace: undefined, isArranged: undefined }
        await this.montage.update({ ...nothing, ...montage })
        this.publish()
      },
      chooseSong: () => this.chooseSong(),
      loadSong: (file) => this.loadSong(file),

      clipNow: () => this.clipNow(),
      stopRecording: () => this.service.stopRecording(),
      resumeRecording: () => this.service.resumeRecording(),
    }
  }

  /** Makes a new video. Returns its ID, or nothing if the player has cancelled it. */
  private async save(kind: Video['kind'], make: (tools: SaveTools) => Promise<Video>) {
    const saving = new AbortController()
    const { signal } = saving
    this.saving = saving
    this.publish()
    try {
      const video = await make({
        ffmpeg: this.ffmpeg,
        encoder: await this.encoderSearch,
        library: this.library,
        settings: this.settings.get(),
        onProgress: (progress) => this.send('saveProgress', progress),
        signal,
      })
      return video.id
    } catch (error) {
      if (signal.aborted) return undefined
      log(`Saving a ${kind} failed.`, error)
      throw new Error(`Couldn't save the ${kind}. Check the log for details.`)
    } finally {
      if (this.saving === saving) this.saving = undefined
      this.publish()
    }
  }

  /** One clip after the other, and none of them twice at once. */
  private async timeKills(ids: string[]): Promise<Record<string, GameEvent[]>> {
    const times = ids.map(async (id) => {
      const time = this.timing.get(id) ?? this.lastTiming.then(() => this.timeKillsOf(id))
      this.timing.set(id, time)
      this.lastTiming = time
      const events = await time
      this.timing.delete(id)
      return [id, events] as const
    })
    return Object.fromEntries(await Promise.all(times))
  }

  /** Without the exact times, a clip can still be cut. */
  private async timeKillsOf(id: string): Promise<GameEvent[]> {
    const { ffmpeg, library } = this
    const { games } = this.settings.get()
    // Nothing is downloaded for games that the player doesn't have.
    const loadPack = async (game: GameId) => (games[game] ? this.packs.load(game) : EMPTY_PACK)
    try {
      return await timeKills(id, { ffmpeg, library, loadPack })
    } catch (error) {
      log("Couldn't time the kills of a clip.", error)
      return library.get(id)?.events ?? []
    }
  }

  /** Copies a video, or a smaller one of it. Returns whether the player can paste it now. */
  private async copyForDiscord(id: string): Promise<boolean> {
    const video = this.library.get(id)
    if (!video || !this.window) return false
    this.copying?.abort()
    const copying = new AbortController()
    const { signal } = copying
    this.copying = copying
    this.publish()
    const limitMB = this.settings.get().discordLimitMB
    try {
      const file = await this.copies.make(video, {
        source: this.library.pathOf(video),
        limitMB,
        onProgress: (progress) => this.send('copyProgress', { id, progress }),
        signal,
      })
      if (signal.aborted || !this.window) return false
      await this.copyFile(file, this.window.getNativeWindowHandle())
      return true
    } catch (error) {
      if (signal.aborted) return false
      if (error instanceof TooLongError) {
        throw new Error(`“${video.title}” is too long for ${limitMB} MB. Trim it first.`)
      }
      log('Copying a video failed.', error)
      throw new Error(`Couldn't copy “${video.title}”. Check the log for details.`)
    } finally {
      if (this.copying === copying) this.copying = undefined
      this.publish()
    }
  }

  private async chooseSong(): Promise<string | undefined> {
    if (!this.window) return undefined
    const { filePaths } = await dialog.showOpenDialog(this.window, {
      title: 'Choose a song',
      filters: [
        { name: 'Audio', extensions: SONG_TYPES },
        { name: 'All files', extensions: ['*'] },
      ],
      properties: ['openFile'],
    })
    const [file] = filePaths
    this.chosenSongs.add(file)
    return file
  }

  private async loadSong(file: string): Promise<Song> {
    this.checkSong(file)
    try {
      return await this.songs.load(file)
    } catch (error) {
      log('Loading a song failed.', error)
      throw new Error(`Couldn't open ${basename(file)}`)
    }
  }

  private checkSong(file: string | undefined): void {
    if (file && !this.chosenSongs.has(file)) throw new Error('Nobody has chosen this song')
  }

  private async updateSettings(changes: Partial<Settings>): Promise<void> {
    const { state } = this.service.status
    if ('libraryFolder' in changes && state !== 'waiting' && state !== 'stopped') {
      throw new Error('Stop recording before you change the folder')
    }
    const { startWithWindows, recordMicrophone } = await this.settings.update(changes)
    if ('recordMicrophone' in changes) {
      this.noteSound('microphone')
      if (recordMicrophone) this.tryMicrophone()
    }
    if ('libraryFolder' in changes) this.openLibrary()
    this.applySettings()
    this.publish()
    await this.library.enforceCap()
    if ('startWithWindows' in changes) await this.changeStart(startWithWindows)
  }

  private async chooseFolder(): Promise<void> {
    if (!this.window) return
    const { filePaths } = await dialog.showOpenDialog(this.window, {
      title: 'Choose a folder for your videos',
      defaultPath: this.library.folder,
      properties: ['openDirectory', 'createDirectory'],
    })
    if (filePaths[0]) await this.updateSettings({ libraryFolder: filePaths[0] })
  }

  /** Tells the player on top of the game that it is being recorded. */
  private greet(game: GameId, { screen }: GameWindow): void {
    const { showOverlay, clipHotkey } = this.settings.get()
    if (!showOverlay) return
    openOverlay(screen, GAMES[game], { hotkey: this.isHotkeyTaken ? '' : clipHotkey })
  }

  private announce({ game, duration, clips, isKept }: RecordingResult): void {
    log(`Recorded ${GAMES[game].name}: ${Math.round(duration)} s, ${clips} clips, kept: ${isKept}`)
    if (clips === 0 && !isKept) return
    const minutes = Math.max(1, Math.round(duration / 60))
    this.notify(
      clips === 0 ? 'Recording saved' : clips === 1 ? '1 new clip' : `${clips} new clips`,
      `From ${minutes} min of ${GAMES[game].name}`,
    )
  }

  private warn(message: string, details?: unknown): void {
    log(message, details)
    this.notify('LitePulse', message)
  }

  private notify(title: string, body: string): void {
    // Kept in a field, because the click is lost once the notification is garbage collected.
    this.notification = new Notification({ title, body, silent: true })
    this.notification.on('click', () => this.openWindow())
    this.notification.show()
  }
}

/** Windows only names the folder for videos while it is there, so not without its drive. */
function findVideosFolder(): string {
  try {
    return app.getPath('videos')
  } catch (error) {
    log("Windows doesn't say where videos go.", error)
    return join(homedir(), 'Videos')
  }
}
