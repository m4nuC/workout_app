// Display formatting + date-key helpers. Metric units only.
import { addDays, format, parseISO } from 'date-fns'

const pad2 = (n: number) => String(n).padStart(2, '0')

/** Clock style: 65 → "1:05", 3725 → "1:02:05", -5 → "-0:05" (overrun). Seconds are floored. */
export function formatDuration(totalSec: number): string {
  const sign = totalSec < 0 ? '-' : ''
  const s = Math.floor(Math.abs(totalSec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return h > 0 ? `${sign}${h}:${pad2(m)}:${pad2(sec)}` : `${sign}${m}:${pad2(sec)}`
}

/** Human style: 6000 → "1 h 40 min", 2700 → "45 min", 30 → "30 s", 90 → "1 min 30 s". */
export function formatDurationHuman(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec))
  if (s < 60) return `${s} s`
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h > 0) return m > 0 ? `${h} h ${m} min` : `${h} h`
  return sec > 0 ? `${m} min ${sec} s` : `${m} min`
}

/**
 * Parse "mm:ss", "h:mm:ss" or a plain number of minutes ("4" → 240, "1.5" → 90).
 * Returns seconds, or null when the text is empty or invalid.
 */
export function parseDuration(text: string): number | null {
  const t = text.trim()
  if (t === '') return null
  if (/^\d+(\.\d+)?$/.test(t)) return Math.round(parseFloat(t) * 60)
  const parts = t.split(':')
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return null
  const nums = parts.map(Number)
  if (nums.slice(1).some((n) => n >= 60)) return null
  return nums.reduce((acc, n) => acc * 60 + n, 0)
}

/** Pace from a time and a distance: (480 s, 2000 m, 500) → "2:00 /500 m". */
export function formatPace(durationSec: number, distanceM: number, perM: 500 | 1000 = 1000): string {
  if (!(distanceM > 0) || !(durationSec > 0)) return '–'
  const secPer = (durationSec / distanceM) * perM
  return `${formatDuration(Math.round(secPer))} /${perM === 1000 ? 'km' : '500 m'}`
}

/** 82.5 → "82.5 kg", 80 → "80 kg". */
export function formatWeight(kg: number): string {
  return `${trimNumber(kg, 2)} kg`
}

/** < 1000 m → "800 m"; otherwise km: 2000 → "2 km", 5250 → "5.25 km". */
export function formatDistance(m: number): string {
  if (Math.abs(m) < 1000) return `${trimNumber(m, 0)} m`
  return `${trimNumber(m / 1000, 2)} km`
}

export function trimNumber(n: number, maxDecimals: number): string {
  return String(Number(n.toFixed(maxDecimals)))
}

/** Local calendar day key 'YYYY-MM-DD' for a Date or ISO timestamp. */
export function toDateKey(date: Date | string): string {
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) return date
  const d = typeof date === 'string' ? new Date(date) : date
  return format(d, 'yyyy-MM-dd')
}

/** Local midnight Date for a 'YYYY-MM-DD' key. */
export function fromDateKey(key: string): Date {
  return parseISO(key)
}

export function todayKey(now: Date = new Date()): string {
  return toDateKey(now)
}

/** '2026-12-07' + 3 → '2026-12-10' (DST safe). */
export function addDaysToKey(key: string, days: number): string {
  return toDateKey(addDays(fromDateKey(key), days))
}

/** "Mon 7 Dec" */
export function formatDateShort(key: string): string {
  return format(fromDateKey(key), 'EEE d MMM')
}

/** "Monday 7 December 2026" */
export function formatDateLong(key: string): string {
  return format(fromDateKey(key), 'EEEE d MMMM yyyy')
}
