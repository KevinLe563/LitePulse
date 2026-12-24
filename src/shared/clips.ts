import { endOf, type GameEvent, type GameEventKind } from './events.ts'
import type { AutoClipRules } from './settings.ts'

/** Part of a recording that is worth a clip. */
export interface ClipPlan {
  start: number
  end: number
  events: GameEvent[]
}

type Switch = 'kills' | 'deaths' | 'assists' | 'matchEnds' | 'roundsWon' | 'roundsLost' | 'tasks'

/** What the switches in the settings stand for. */
export const SWITCHES: Record<Switch, GameEventKind[]> = {
  kills: ['kill'],
  deaths: ['death'],
  assists: ['assist'],
  matchEnds: ['victory', 'knockout'],
  roundsWon: ['win'],
  roundsLost: ['loss'],
  tasks: ['task'],
}

/** Decides which parts of a recording become clips. */
export function planClips(events: GameEvent[], rules: AutoClipRules): ClipPlan[] {
  if (!rules.enabled) return []

  const wanted = Object.entries(SWITCHES)
    .filter(([name]) => rules[name as Switch])
    .flatMap(([, kinds]) => kinds)
  const found = events.filter(({ kind }) => wanted.includes(kind))
  const kills = found.filter((e) => e.kind === 'kill' && (e.headshot || !rules.headshotsOnly))
  const moments = [
    ...streaksOf(kills, rules.streakGap).filter((streak) => streak.length >= rules.minKills),
    ...found.filter(({ kind }) => kind !== 'kill').map((event) => [event]),
  ]

  const plans: ClipPlan[] = []
  for (const moment of moments.sort((a, b) => a[0].time - b[0].time)) {
    const [{ kind, time, start = time }] = moment
    const plan = {
      start: Math.max(0, start - rules.secondsBefore),
      end: endOf(moment[moment.length - 1]) + rules.secondsAfter,
      events: moment,
    }
    // Tasks often follow each other closely, but every run is worth a clip of its own.
    const previous = kind === 'task' ? undefined : plans.at(-1)
    const end = previous && Math.max(previous.end, plan.end)
    if (previous && end && plan.start <= previous.end && end - previous.start <= rules.maxLength) {
      previous.end = end
      previous.events = [...previous.events, ...moment].sort((a, b) => a.time - b.time)
    } else {
      plans.push(plan)
    }
  }
  return plans
}

/** Groups events that follow each other within `gap` seconds. */
function streaksOf(events: GameEvent[], gap: number): GameEvent[][] {
  const streaks: GameEvent[][] = []
  for (const event of events) {
    const last = streaks.at(-1)
    if (last && event.time - last[last.length - 1].time <= gap) last.push(event)
    else streaks.push([event])
  }
  return streaks
}

/**
 * Plans clips while the game is still going on.
 *
 * A clip is handed out once nothing that happens later could still become part of it.
 */
export class LivePlanner {
  private events: GameEvent[] = []

  add(events: GameEvent[]): void {
    this.events = [...this.events, ...events].sort((a, b) => a.time - b.time)
  }

  /** Clips that are final, given that every event before `knownUntil` has been added. */
  take(knownUntil: number, rules: AutoClipRules): ClipPlan[] {
    const reach = Math.max(rules.streakGap, rules.secondsBefore + rules.secondsAfter)
    const isSettled = (event: GameEvent) => endOf(event) + reach < knownUntil
    const isFinal = (plan: ClipPlan) => plan.events.every(isSettled) && plan.end < knownUntil

    const plans = planClips(this.events, rules)
    const waiting = new Set(plans.filter((plan) => !isFinal(plan)).flatMap((plan) => plan.events))
    // Settled events that no clip needs are dropped, so a later change of rules can't revive them.
    this.events = this.events.filter((event) => waiting.has(event) || !isSettled(event))
    return plans.filter(isFinal)
  }
}
