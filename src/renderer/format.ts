import { countEvents, type GameEvent, type GameEventKind } from '../shared/events.ts'

/** "3:07" or "1:03:07", and "3:07.4" when every tenth counts. */
export function formatTime(seconds: number, withTenths = false): string {
  const tenths = Math.floor(Math.max(0, seconds) * 10 + 1e-6)
  const whole = Math.floor(tenths / 10)
  const [h, m, s] = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60]
  const two = (value: number) => `${value}`.padStart(2, '0')
  const text = h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`
  return withTenths ? `${text}.${tenths % 10}` : text
}

/** "1.2 GB", "340 MB" or "5 KB". */
export function formatSize(bytes: number): string {
  const megabytes = bytes / 1024 ** 2
  if (bytes > 0 && megabytes < 1) return `${Math.ceil(bytes / 1024)} KB`
  if (megabytes < 1000) return `${Math.round(megabytes)} MB`
  const gigabytes = megabytes / 1024
  return `${gigabytes.toFixed(gigabytes < 100 ? 1 : 0)} GB`
}

/** "Today", "Yesterday" or "Saturday, December 19". */
export function formatDay(time: number, now = Date.now()): string {
  const day = startOfDay(time)
  const today = startOfDay(now)
  if (day === today) return 'Today'
  if (day === startOfDay(today - 1)) return 'Yesterday'
  const isThisYear = new Date(time).getFullYear() === new Date(now).getFullYear()
  return new Intl.DateTimeFormat('en', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: isThisYear ? undefined : 'numeric',
  }).format(time)
}

/** "today", "yesterday", "5 days ago" or "3 months ago". */
export function formatDaysAgo(time: number, now = Date.now()): string {
  // Some days have an hour more or less.
  const days = Math.round((startOfDay(now) - startOfDay(time)) / (24 * 60 * 60_000))
  const format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
  if (days < 31) return format.format(-days, 'day')
  return format.format(-Math.round(days / 30.4), 'month')
}

/** The time of day, with a 12 or 24 hour clock depending on the computer. */
export function formatClock(time: number): string {
  const { hourCycle } = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions()
  return new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit', hourCycle }).format(
    time,
  )
}

export function count(amount: number, one: string, many = `${one}s`): string {
  return `${amount} ${amount === 1 ? one : many}`
}

/** What one event is called, and several of them. */
const EVENT_NAMES: Record<GameEventKind, [one: string, many: string]> = {
  kill: ['kill', 'kills'],
  death: ['death', 'deaths'],
  assist: ['assist', 'assists'],
  victory: ['victory', 'victories'],
  knockout: ['knockout', 'knockouts'],
  win: ['round won', 'rounds won'],
  loss: ['round lost', 'rounds lost'],
  task: ['task', 'tasks'],
  bookmark: ['bookmark', 'bookmarks'],
}

/** "3 kills, 1 death", or an empty text when nothing happened. */
export function summarize(events: GameEvent[]): string {
  return countEvents(events)
    .filter(([kind]) => kind !== 'bookmark')
    .map(([kind, amount]) => count(amount, ...EVENT_NAMES[kind]))
    .join(', ')
}

function startOfDay(time: number): number {
  return new Date(time).setHours(0, 0, 0, 0)
}
