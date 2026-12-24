import { isSameText, isStill, type LoadingPage } from './loadingPage.ts'

/** What is hidden for a shorter time than this can't have hidden anything. In seconds. */
const MAX_GAP = 0.6
/** The game can stand still for some seconds. Without a look for longer, it was minimized. */
const MAX_STANDSTILL = 8
/** While it creates the player on this computer, the game stands still for longer than this. */
const MIN_STANDSTILL = 1
/** With a countdown, the page is gone for this long before a raid, and else for a moment. */
const COUNTDOWN = 12.5
const FADE = 1.5
/** Nobody waits for others for longer than this. In seconds. */
const MAX_WAIT = 150
/** The game says that it goes on this many seconds before the player is there. */
const LEAD = 0.3

/** One thing that the game does while it loads. */
interface Step {
  /** The first look at it. */
  page: LoadingPage
  /** When it began. Unknown if something else was on top of the page then. */
  start?: number
  /** Whether nothing that has happened during the step can have been missed. */
  isFollowed: boolean
  /** How many looks there were, and how many of them have shown a percentage. */
  looks: number
  percentages: number
  /** Since when all of it is done, and how many looks in a row have denied that. */
  doneSince?: number
  doubts: number
  /** When the picture has changed. It does that all the time, unless the game stands still. */
  changes: number[]
}

/**
 * Follows what the game does while it loads a raid. The kill list after the raid doesn't count
 * from the start of the raid, but from when the player has been created.
 *
 * On a server, that is when the game begins to wait for the other players. It shows a
 * percentage for most of what it does, but not for that, or it says at once that 100% of them
 * are there. In a raid without a server, it is the end of the first standstill in the last step.
 *
 * Players can open their inventory on top of the page, or do something else on their computer.
 * If that hides the moment, the kills can't be placed in the video.
 */
export class LoadingScreen {
  private steps: Step[] = []
  /** A step that has only been seen once so far, which can be a mistake. */
  private next: Step | undefined
  private last: { page: LoadingPage; time: number } | undefined
  private isHidden = false
  /** The first look at the picture that is still there. */
  private still: LoadingPage | undefined

  add(page: LoadingPage, time: number): void {
    const { last } = this
    const gap = last ? time - last.time : Number.POSITIVE_INFINITY
    const isInterrupted = gap > (this.isHidden ? MAX_GAP : MAX_STANDSTILL)
    const hasChanged = !this.still || !isStill(page, this.still)
    if (hasChanged) this.still = page
    this.last = { page, time }
    this.isHidden = false

    const step = this.steps.at(-1)
    if (
      step &&
      (isSameText(page, step.page) || (last && !this.next && isSameText(page, last.page)))
    ) {
      this.next = undefined
      if (isInterrupted) step.isFollowed = false
      if (hasChanged && step.isFollowed) step.changes.push(time)
      note(step, page, time)
      return
    }
    if (this.next && isSameText(page, this.next.page)) {
      // The player has gone back to the menu, and starts another raid.
      if (this.steps.some((old) => isSameText(page, old.page))) this.steps = []
      this.steps.push(this.next)
      if (hasChanged && this.next.isFollowed) this.next.changes.push(time)
      note(this.next, page, time)
      this.next = undefined
      return
    }
    const start = isInterrupted ? undefined : time
    const counts = { looks: 0, percentages: 0, doubts: 0 }
    this.next = { page, start, isFollowed: !isInterrupted, ...counts, changes: [time] }
    note(this.next, page, time)
  }

  /** The game shows something else for now. */
  hide(): void {
    this.isHidden = true
  }

  /**
   * When the clock of the kill list began to run, if that can be told.
   * @param raidStart When the raid began.
   * @param hasCountdown Whether there was a countdown before that. There is none for players
   * who join a raid that has already begun.
   */
  findClock(raidStart: number, hasCountdown: boolean): number | undefined {
    const moment = findWait(this.steps) ?? this.findLastStep(raidStart, hasCountdown)
    return moment !== undefined && raidStart - moment < MAX_WAIT ? moment : undefined
  }

  /** Finds the moment by what comes last. */
  private findLastStep(raidStart: number, hasCountdown: boolean): number | undefined {
    const { steps } = this
    const [before, final] = [steps.at(-2), steps.at(-1)]
    const isGone = raidStart - (this.last?.time ?? 0) > (hasCountdown ? COUNTDOWN : FADE)
    if (!final || isGone) return undefined
    if (!hasPercentage(final)) {
      // Without a server, the last step is to start the game on this computer.
      const isAllSeen = steps.slice(1).every(({ start }) => start !== undefined)
      const isLocal = hasCountdown || (isAllSeen && !hasPercentage(steps[0]))
      return isLocal ? findWakeUp(final.changes) : undefined
    }
    // Before a countdown, the last step is to load the other players.
    const wait = hasCountdown ? final.start !== undefined && before : final
    return wait ? startOfWait(wait) : undefined
  }
}

/**
 * Finds the wait for the other players without knowing how it goes on. First, the game loads
 * the map and shows percentages. Then it connects to a server, without any. After that, there
 * are percentages again, until it waits.
 */
function findWait(steps: Step[]): number | undefined {
  let position = -1
  for (const isLoading of [true, false, true, false]) {
    position = steps.findIndex((step, i) => i > position && hasPercentage(step) === isLoading)
    if (position < 0) return undefined
  }
  return startOfWait(steps[position])
}

function startOfWait(step: Step): number | undefined {
  const moment = hasPercentage(step) ? step.doneSince : step.start
  return moment && moment + LEAD
}

/** When the game went on after it had stood still for the first time. */
function findWakeUp(changes: number[]): number | undefined {
  const isStandstill = (i: number) => changes[i + 1] - changes[i] >= MIN_STANDSTILL
  const first = changes.findIndex((_, i) => isStandstill(i))
  // A single change in between can be something that has popped up on top of the game.
  return first < 0 ? undefined : changes.find((_, i) => i > first && !isStandstill(i))
}

const hasPercentage = ({ looks, percentages }: Step) => percentages > looks / 2

function note(step: Step, { progress }: LoadingPage, time: number): void {
  step.looks++
  if (progress) step.percentages++
  if (progress === 'some') step.isFollowed = true
  if (progress === 'all') {
    if (step.isFollowed) step.doneSince ??= time
    step.doubts = 0
  } else if (++step.doubts > 1) step.doneSince = undefined
}
