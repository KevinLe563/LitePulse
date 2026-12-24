import type { GameEvent } from '../../../shared/events.ts'
import { readKillTimes } from './killList.ts'
import { readLoadingPage } from './loadingPage.ts'
import { LoadingScreen } from './loadingScreen.ts'
import { type Page, recognizePage } from './pages.ts'
import type { Screen } from './screen.ts'

/** The kill list only has full seconds, so on average a kill was half a second later. */
const HALF_SECOND = 0.5
/** How long it takes from a deadly shot until everything is black. In seconds. */
const FADE = 1
/** Between a raid and the page with its result, it is black for longer than this. */
const MIN_BLACK = 2
/** That was not more than this many seconds before. */
const MAX_BLACK_AGO = 60
/** Right after the start of a raid, it is black too. In seconds. */
const RAID_START = 5
/** A kill can seem to be this many seconds after the end of the raid, because of the rounding. */
const TOLERANCE = 2
/** When the pages about a raid are gone for this many seconds, the player is done with them. */
const DONE = 3

interface Raid {
  /** When the player got into it. */
  start: number
  /** Where in the video the kill list begins to count, if that is known. */
  clock?: number
}

interface Result {
  end: number
  isDead: boolean
  /** How many kills the list has for each time, as far as the player has scrolled. */
  kills: Map<number, number>
  lastSeen: number
  hasNews: boolean
}

/** Follows raids by the pages before and after them. */
export class RaidTracker {
  private loading: LoadingScreen | undefined
  private hasCountdown = false
  private raid: Raid | undefined
  /** Whether a new map has followed the last one without a result in between. */
  private isGoingOn = false
  private result: Result | undefined
  private reported: GameEvent[] = []
  /** When it was black lately, and until when. */
  private darkness: Array<{ from: number; to: number }> = []
  private isDark = false

  look(screen: Screen, time: number): GameEvent[] {
    const page = recognizePage(screen)
    this.followDarkness(page === 'black', time)
    if (page) {
      this.followPage(page, time)
      return []
    }
    const loading = readLoadingPage(screen)
    if (loading) {
      const events = this.report()
      this.loading ??= this.startLoading()
      this.loading.add(loading, time)
      return events
    }
    this.loading?.hide()
    if (this.raid) this.addKills(readKillTimes(screen), time)
    return this.result && time - this.result.lastSeen > DONE ? this.report() : []
  }

  /** The events that were still undecided when the recording ended. */
  flush(): GameEvent[] {
    return this.report()
  }

  private followDarkness(isDark: boolean, time: number): void {
    if (isDark && !this.isDark) this.darkness.push({ from: time, to: time })
    // The game can stand still while it is black, and then there are no looks.
    const last = this.darkness.at(-1)
    if (last && this.isDark) last.to = time
    this.isDark = isDark
    this.darkness = this.darkness.filter(({ to }) => time - to < MAX_BLACK_AGO)
  }

  private followPage(page: Page, time: number): void {
    switch (page) {
      case 'countdown':
        this.hasCountdown = true
        break
      case 'black':
        if (this.loading) this.startRaid(this.loading, time)
        break
      case 'dead': {
        const result = this.findResult(time)
        result.hasNews ||= !result.isDead
        result.isDead = true
        break
      }
      case 'survived':
        this.findResult(time)
    }
  }

  private startLoading(): LoadingScreen {
    this.isGoingOn = this.raid?.clock !== undefined && !this.result
    this.hasCountdown = false
    this.raid = undefined
    this.result = undefined
    this.reported = []
    return new LoadingScreen()
  }

  private startRaid(loading: LoadingScreen, time: number): void {
    const clock = loading.findClock(time, this.hasCountdown)
    this.raid = { start: time, clock: this.isGoingOn ? undefined : clock }
    this.loading = undefined
  }

  /** The result of the last raid, for whose pages the game shows one now. */
  private findResult(time: number): Result {
    const { raid } = this
    this.result ??= {
      end: this.findEnd(raid ? raid.start + RAID_START : 0) ?? time,
      isDead: false,
      kills: new Map(),
      lastSeen: time,
      hasNews: false,
    }
    this.result.lastSeen = time
    return this.result
  }

  private findEnd(after: number): number | undefined {
    const lengthOf = ({ from, to }: { from: number; to: number }) => to - from
    const [longest] = this.darkness
      .filter((phase) => phase.from > after && lengthOf(phase) >= MIN_BLACK)
      .sort((a, b) => lengthOf(b) - lengthOf(a))
    return longest?.from
  }

  private addKills(times: number[], time: number): void {
    if (times.length === 0) return
    const result = this.findResult(time)
    for (const kill of new Set(times)) {
      const amount = times.filter((other) => other === kill).length
      if (amount <= (result.kills.get(kill) ?? 0)) continue
      result.kills.set(kill, amount)
      result.hasNews = true
    }
  }

  /** What is new since the last report. */
  private report(): GameEvent[] {
    const { raid, result } = this
    if (!result?.hasNews) return []
    result.hasNews = false
    const events: GameEvent[] = []
    if (result.isDead) events.push({ kind: 'death', time: result.end - FADE })
    if (raid?.clock !== undefined) {
      const clock = raid.clock + HALF_SECOND
      const kills = [...result.kills].flatMap(([time, amount]) =>
        new Array<GameEvent>(amount).fill({ kind: 'kill', time: clock + time }),
      )
      // Otherwise the list counts from something else.
      const fits = ({ time }: GameEvent) => time > raid.start && time < result.end + TOLERANCE
      if (kills.every(fits)) events.push(...kills)
    }
    const old = [...this.reported]
    const news = events.filter((event) => {
      const i = old.findIndex(({ kind, time }) => kind === event.kind && time === event.time)
      if (i >= 0) old.splice(i, 1)
      return i < 0
    })
    this.reported.push(...news)
    return news.sort((a, b) => a.time - b.time)
  }
}
