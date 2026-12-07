// Pure helpers for the library feature (unit-tested in logic.test.ts).
import { formatDistance, formatDuration, formatPace, formatWeight, toDateKey, trimNumber } from '@/domain/format'
import { TRACKING_MODES, type Exercise, type SetLog, type SetValues, type TrackingMode } from '@/domain/types'

export const modeLabel = (mode: TrackingMode): string => TRACKING_MODES.find((m) => m.id === mode)?.label ?? mode

// ---------------------------------------------------------------- list filter

export interface LibraryFilter {
  query: string
  category: string | null
  tag: string | null
}

/** Name / tag / category / description search + category and tag filters. */
export function filterExercises(exercises: Exercise[], { query, category, tag }: LibraryFilter): Exercise[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return exercises.filter((e) => {
    if (category && e.category !== category) return false
    if (tag && !e.tags.some((t) => t.toLowerCase() === tag.toLowerCase())) return false
    if (words.length === 0) return true
    const hay = [e.name, e.category, modeLabel(e.mode), ...e.tags].join(' ').toLowerCase()
    return words.every((w) => hay.includes(w))
  })
}

/** Distinct tags in use (case-insensitive, first spelling wins), sorted. */
export function allTags(exercises: Exercise[]): string[] {
  const seen = new Map<string, string>()
  for (const e of exercises) for (const t of e.tags) if (!seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t)
  return [...seen.values()].sort((a, b) => a.localeCompare(b))
}

/** Categories to offer: the configured list plus any used by exercises (order kept, extras appended). */
export function categoryOptions(configured: string[], used: (string | null | undefined)[]): string[] {
  const out = [...configured]
  for (const c of used) if (c && !out.includes(c)) out.push(c)
  return out
}

// ---------------------------------------------------------------------- tags

/** Split typed text into tags ("barbell, bench" → ["barbell", "bench"]). */
export function parseTags(text: string): string[] {
  return text
    .split(/[,;\n]/)
    .map((t) => t.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
}

/** Append tags, skipping case-insensitive duplicates. */
export function addTags(tags: string[], added: string[]): string[] {
  const out = [...tags]
  for (const t of added) if (!out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t)
  return out
}

// -------------------------------------------------------------------- video

/** YouTube video id from any common link form, or null. */
export function youTubeId(url: string | null | undefined): string | null {
  if (!url) return null
  let u: URL
  try {
    u = new URL(url.trim().startsWith('http') ? url.trim() : `https://${url.trim()}`)
  } catch {
    return null
  }
  const host = u.hostname.replace(/^(www|m|music)\./, '')
  const valid = (id: string | null | undefined) => (id && /^[\w-]{11}$/.test(id) ? id : null)
  if (host === 'youtu.be') return valid(u.pathname.split('/')[1])
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') return valid(u.searchParams.get('v'))
    const m = /^\/(embed|shorts|live|v)\/([^/?#]+)/.exec(u.pathname)
    if (m) return valid(m[2])
  }
  return null
}

/** Start offset in seconds from `t=90`, `t=1m30s` or `start=90`. */
export function youTubeStart(url: string): number {
  let u: URL
  try {
    u = new URL(url.trim().startsWith('http') ? url.trim() : `https://${url.trim()}`)
  } catch {
    return 0
  }
  const t = u.searchParams.get('t') ?? u.searchParams.get('start')
  if (!t) return 0
  if (/^\d+$/.test(t)) return Number(t)
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t)
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0
}

/** Privacy-friendly embed URL for a YouTube link, or null if not YouTube. */
export function youTubeEmbedUrl(url: string | null | undefined): string | null {
  const id = youTubeId(url)
  if (!id) return null
  const start = youTubeStart(url!)
  return `https://www.youtube-nocookie.com/embed/${id}${start > 0 ? `?start=${start}` : ''}`
}

/** "" / null → null; adds https:// when missing; returns undefined when not a usable URL. */
export function normalizeVideoUrl(text: string): string | null | undefined {
  const t = text.trim()
  if (!t) return null
  const withScheme = /^https?:\/\//i.test(t) ? t : `https://${t}`
  try {
    const u = new URL(withScheme)
    return u.hostname.includes('.') ? withScheme : undefined
  } catch {
    return undefined
  }
}

// -------------------------------------------------------------------- media

/** Size that fits inside max × max keeping the aspect ratio (never upscales). */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const longest = Math.max(width, height)
  if (longest <= max) return { width, height }
  const scale = max / longest
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/** Move an item and return the new array (indices clamped). */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  const out = [...list]
  if (from < 0 || from >= out.length) return out
  const target = Math.max(0, Math.min(out.length - 1, to))
  const [item] = out.splice(from, 1)
  out.splice(target, 0, item)
  return out
}

/** sortOrder changes needed so the items take positions 0..n-1 in the given order. */
export function sortOrderChanges(ordered: { id: string; sortOrder: number }[]): { id: string; sortOrder: number }[] {
  return ordered.flatMap((m, i) => (m.sortOrder === i ? [] : [{ id: m.id, sortOrder: i }]))
}

// ------------------------------------------------------------------ history

export interface HistoryGroup {
  sessionId: string
  date: string // 'YYYY-MM-DD' of the first log
  completedAt: string // latest log time (sort key)
  logs: SetLog[] // timeline order
}

/** Logs of one exercise grouped by session, newest session first. */
export function groupLogsBySession(logs: SetLog[]): HistoryGroup[] {
  const map = new Map<string, SetLog[]>()
  for (const log of logs) {
    if (log.deletedAt) continue
    const list = map.get(log.sessionId) ?? []
    list.push(log)
    map.set(log.sessionId, list)
  }
  const groups: HistoryGroup[] = []
  for (const [sessionId, list] of map) {
    list.sort((a, b) => a.order - b.order || a.completedAt.localeCompare(b.completedAt))
    const first = list.reduce((a, b) => (a.completedAt <= b.completedAt ? a : b))
    const last = list.reduce((a, b) => (a.completedAt >= b.completedAt ? a : b))
    groups.push({ sessionId, date: toDateKey(first.completedAt), completedAt: last.completedAt, logs: list })
  }
  return groups.sort((a, b) => b.completedAt.localeCompare(a.completedAt))
}

/** One-line description of what was done in a set. */
export function formatSetValues(mode: TrackingMode, v: SetValues): string {
  const parts: string[] = []
  switch (mode) {
    case 'weighted':
      if (v.weightKg != null && v.reps != null) parts.push(`${formatWeight(v.weightKg)} × ${v.reps}`)
      else if (v.weightKg != null) parts.push(formatWeight(v.weightKg))
      else if (v.reps != null) parts.push(`${v.reps} reps`)
      if (v.rpe != null) parts.push(`RPE ${trimNumber(v.rpe, 1)}`)
      break
    case 'reps':
      if (v.reps != null) parts.push(`${v.reps} reps`)
      break
    case 'distance':
      if (v.distanceM != null) parts.push(formatDistance(v.distanceM))
      if (v.durationSec != null) parts.push(`in ${formatDuration(v.durationSec)}`)
      if (v.distanceM && v.durationSec) parts.push(`(${formatPace(v.durationSec, v.distanceM, v.distanceM <= 5000 ? 500 : 1000)})`)
      return parts.join(' ') || '–'
    case 'duration':
      if (v.durationSec != null) parts.push(formatDuration(v.durationSec))
      if (v.distanceM != null) parts.push(formatDistance(v.distanceM))
      if (v.calories != null) parts.push(`${trimNumber(v.calories, 0)} kcal`)
      if (v.avgWatts != null) parts.push(`${trimNumber(v.avgWatts, 0)} W`)
      if (v.intensity) parts.push(v.intensity)
      break
    case 'hold':
      if (v.durationSec != null) parts.push(`${formatDuration(v.durationSec)} hold`)
      break
    case 'climb':
      if (v.grade) parts.push(v.grade)
      if (v.attempts != null) parts.push(`${v.attempts} ${v.attempts === 1 ? 'attempt' : 'attempts'}`)
      if (v.sent != null) parts.push(v.sent ? 'sent' : 'not sent')
      break
  }
  return parts.join(' · ') || '–'
}

// ------------------------------------------------------------------- charts

/** Format a chart value for its unit (s → m:ss, m → km, …). */
export function formatMetric(value: number, unit: string, gradeLabels?: Map<number, string>): string {
  switch (unit) {
    case 's':
      return formatDuration(value)
    case 'm':
      return formatDistance(value)
    case 'kg':
      return formatWeight(value)
    case 'reps':
      return `${trimNumber(value, 0)} reps`
    case 'W':
      return `${trimNumber(value, 0)} W`
    case 'grade':
      return gradeLabels?.get(value) ?? String(value)
    default:
      return trimNumber(value, 1)
  }
}

/** Distinct distances logged (counting sets), most frequent first, for the distance-mode chart. */
export function standardDistances(logs: SetLog[]): number[] {
  const counts = new Map<number, number>()
  for (const l of logs) {
    if (l.deletedAt || l.skipped || l.setType === 'warmup') continue
    const d = l.actual.distanceM
    if (d && d > 0 && l.actual.durationSec) counts.set(d, (counts.get(d) ?? 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([d]) => d)
}
