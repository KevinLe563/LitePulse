import type { GameEvent } from '../shared/events.ts'

/** "3:07" or "1:03:07", and "3:07.4" when every tenth counts. */
export function formatTime(seconds: number, withTenths = false): string {
  const tenths = Math.floor(Math.max(0, seconds) * 10 + 1e-6)
  const whole = Math.floor(tenths / 10)
  const [h, m, s] = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60]
  const two = (value: number) => `${value}`.padStart(2, '0')
  const text = h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`
  return withTenths ? `${text}.${tenths % 10}` : text
}

/** "1.2 GB" or "340 MB". */
export function formatSize(bytes: number): string {
  const megabytes = bytes / 1024 ** 2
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

/** "3 kills, 1 death", or an empty text when nothing happened. */
export function summarize(events: GameEvent[]): string {
  const of = (kind: GameEvent['kind']) => events.filter((event) => event.kind === kind).length
  const [kills, deaths, assists] = [of('kill'), of('death'), of('assist')]
  return [
    kills > 0 && count(kills, 'kill'),
    deaths > 0 && count(deaths, 'death'),
    assists > 0 && count(assists, 'assist'),
  ]
    .filter(Boolean)
    .join(', ')
}

function startOfDay(time: number): number {
  return new Date(time).setHours(0, 0, 0, 0)
}
