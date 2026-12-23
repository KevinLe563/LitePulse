import type { GameEvent } from '../../shared/events.ts'
import type { AutoClipRules } from '../../shared/settings.ts'

/** Part of a recording that is worth a clip. */
export interface ClipPlan {
  start: number
  end: number
  events: GameEvent[]
}

/** Decides which parts of a recording become clips. */
export function planClips(events: GameEvent[], rules: AutoClipRules): ClipPlan[] {
  if (!rules.enabled) return []

  const moments: GameEvent[][] = []
  if (rules.kills) {
    const kills = events.filter((e) => e.kind === 'kill' && (e.headshot || !rules.headshotsOnly))
    moments.push(...streaksOf(kills, rules.streakGap).filter((s) => s.length >= rules.minKills))
  }
  if (rules.deaths) moments.push(...events.filter((e) => e.kind === 'death').map((e) => [e]))
  if (rules.assists) moments.push(...events.filter((e) => e.kind === 'assist').map((e) => [e]))

  const plans: ClipPlan[] = []
  for (const moment of moments.sort((a, b) => a[0].time - b[0].time)) {
    const plan = {
      start: Math.max(0, moment[0].time - rules.secondsBefore),
      end: moment[moment.length - 1].time + rules.secondsAfter,
      events: moment,
    }
    const previous = plans.at(-1)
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
    const isSettled = (event: GameEvent) => event.time + reach < knownUntil
    const isFinal = (plan: ClipPlan) => plan.events.every(isSettled) && plan.end < knownUntil

    const plans = planClips(this.events, rules)
    const waiting = new Set(plans.filter((plan) => !isFinal(plan)).flatMap((plan) => plan.events))
    // Settled events that no clip needs are dropped, so a later change of rules can't revive them.
    this.events = this.events.filter((event) => waiting.has(event) || !isSettled(event))
    return plans.filter(isFinal)
  }
}
