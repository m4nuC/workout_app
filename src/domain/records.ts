// Personal records, chart series and proposals. SPEC §3 and §7.
import { toDateKey } from './format'
import { roundToIncrement } from './progression'
import type { SetLog, TrackingMode } from './types'

/** Estimated 1RM, Epley: w × (1 + reps/30). A single rep returns the weight itself. */
export function epley1RM(weightKg: number, reps: number): number {
  if (!(weightKg > 0) || !(reps > 0)) return 0
  if (reps === 1) return weightKg
  return weightKg * (1 + reps / 30)
}

/** Logs that count for records/charts: completed, not skipped, not warm-up. */
export function countingLogs(logs: SetLog[]): SetLog[] {
  return logs.filter((l) => !l.deletedAt && !l.skipped && l.setType !== 'warmup')
}

export type RecordKind =
  | 'heaviestWeight'
  | 'best1RM'
  | 'mostRepsAtWeight'
  | 'mostReps'
  | 'bestTimeForDistance'
  | 'longestDistanceForDuration'
  | 'longestHold'
  | 'hardestGrade'

export interface PersonalRecord {
  key: string // unique per exercise, e.g. "mostRepsAtWeight:80"
  kind: RecordKind
  label: string // e.g. "Most reps at 80 kg"
  value: number // kg, reps, seconds, metres, or grade rank for climb
  unit: 'kg' | 'reps' | 's' | 'm' | 'grade'
  display?: string // grade string for climb
  better: 'higher' | 'lower'
  logId: string
  sessionId: string
  date: string // 'YYYY-MM-DD'
}

/**
 * Rank a climbing grade so grades of one scale compare: V-scale (V0…V17),
 * Font/French (5c, 6a, 6a+, 7b…) and YDS (5.10a). Unknown → -1.
 */
export function gradeRank(grade: string): number {
  const g = grade.trim().toLowerCase()
  let m = /^v(\d+)$/.exec(g)
  if (m) return Number(m[1]) * 10
  m = /^5\.(\d+)([abcd])?([+-])?$/.exec(g)
  if (m) return Number(m[1]) * 10 + (m[2] ? 'abcd'.indexOf(m[2]) * 2 : 3) + (m[3] === '+' ? 1 : m[3] === '-' ? -1 : 0)
  m = /^(\d)([abc])?(\+)?$/.exec(g)
  if (m) return Number(m[1]) * 10 + (m[2] ? 'abc'.indexOf(m[2]) * 3 : 0) + (m[3] ? 1 : 0)
  return -1
}

/** Best values for one exercise (all logs must belong to the same exercise/mode). */
export function recordsFor(mode: TrackingMode, logs: SetLog[]): PersonalRecord[] {
  const valid = countingLogs(logs)
  const best = new Map<string, PersonalRecord>()
  const offer = (log: SetLog, r: Omit<PersonalRecord, 'logId' | 'sessionId' | 'date'>) => {
    const current = best.get(r.key)
    const isBetter = !current || (r.better === 'higher' ? r.value > current.value : r.value < current.value)
    if (isBetter) best.set(r.key, { ...r, logId: log.id, sessionId: log.sessionId, date: toDateKey(log.completedAt) })
  }

  for (const log of valid) {
    const a = log.actual
    switch (mode) {
      case 'weighted':
        if (a.weightKg && a.weightKg > 0) {
          offer(log, { key: 'heaviestWeight', kind: 'heaviestWeight', label: 'Heaviest weight', value: a.weightKg, unit: 'kg', better: 'higher' })
          if (a.reps && a.reps > 0) {
            offer(log, { key: 'best1RM', kind: 'best1RM', label: 'Best est. 1RM', value: round1(epley1RM(a.weightKg, a.reps)), unit: 'kg', better: 'higher' })
            offer(log, { key: `mostRepsAtWeight:${a.weightKg}`, kind: 'mostRepsAtWeight', label: `Most reps at ${a.weightKg} kg`, value: a.reps, unit: 'reps', better: 'higher' })
          }
        }
        break
      case 'reps':
        if (a.reps && a.reps > 0) offer(log, { key: 'mostReps', kind: 'mostReps', label: 'Most reps in a set', value: a.reps, unit: 'reps', better: 'higher' })
        break
      case 'distance':
        if (a.distanceM && a.distanceM > 0 && a.durationSec && a.durationSec > 0)
          offer(log, { key: `bestTimeForDistance:${a.distanceM}`, kind: 'bestTimeForDistance', label: `Best time for ${a.distanceM} m`, value: a.durationSec, unit: 's', better: 'lower' })
        break
      case 'duration':
        if (a.durationSec && a.durationSec > 0 && a.distanceM && a.distanceM > 0)
          offer(log, { key: `longestDistanceForDuration:${a.durationSec}`, kind: 'longestDistanceForDuration', label: `Longest distance in ${Math.round(a.durationSec / 60)} min`, value: a.distanceM, unit: 'm', better: 'higher' })
        break
      case 'hold':
        if (a.durationSec && a.durationSec > 0) offer(log, { key: 'longestHold', kind: 'longestHold', label: 'Longest hold', value: a.durationSec, unit: 's', better: 'higher' })
        break
      case 'climb':
        if (a.sent && a.grade && gradeRank(a.grade) >= 0)
          offer(log, { key: 'hardestGrade', kind: 'hardestGrade', label: 'Hardest grade sent', value: gradeRank(a.grade), unit: 'grade', display: a.grade, better: 'higher' })
        break
    }
  }
  return [...best.values()]
}

export interface SeriesPoint {
  date: string // 'YYYY-MM-DD' of the session
  sessionId: string
  values: Record<string, number>
  grade?: string // climb: hardest grade sent that session
}

/** Which values seriesFor() emits per mode (for chart legends/selectors). */
export const SERIES_KEYS: Record<TrackingMode, { key: string; label: string; unit: string }[]> = {
  weighted: [
    { key: 'topWeightKg', label: 'Top set weight', unit: 'kg' },
    { key: 'est1RM', label: 'Est. 1RM', unit: 'kg' },
    { key: 'volumeKg', label: 'Volume', unit: 'kg' },
  ],
  reps: [
    { key: 'bestSet', label: 'Best set', unit: 'reps' },
    { key: 'totalReps', label: 'Total reps', unit: 'reps' },
  ],
  distance: [
    { key: 'timeSec', label: 'Time', unit: 's' },
    { key: 'distanceM', label: 'Distance', unit: 'm' },
  ],
  duration: [
    { key: 'distanceM', label: 'Distance', unit: 'm' },
    { key: 'avgWatts', label: 'Avg watts', unit: 'W' },
    { key: 'durationSec', label: 'Duration', unit: 's' },
  ],
  hold: [{ key: 'longestSec', label: 'Longest hold', unit: 's' }],
  climb: [{ key: 'gradeRank', label: 'Hardest grade sent', unit: 'grade' }],
}

/**
 * One chart point per session (oldest first), computed from counting logs.
 * distance: the longest set of the session (distanceM, timeSec).
 */
export function seriesFor(mode: TrackingMode, logs: SetLog[]): SeriesPoint[] {
  const bySession = new Map<string, SetLog[]>()
  for (const log of countingLogs(logs)) {
    const list = bySession.get(log.sessionId) ?? []
    list.push(log)
    bySession.set(log.sessionId, list)
  }
  const points: (SeriesPoint & { sortKey: string })[] = []
  for (const [sessionId, list] of bySession) {
    const first = list.reduce((a, b) => (a.completedAt <= b.completedAt ? a : b))
    const point: SeriesPoint & { sortKey: string } = { date: toDateKey(first.completedAt), sessionId, values: {}, sortKey: first.completedAt }
    const v = point.values
    const acts = list.map((l) => l.actual)
    switch (mode) {
      case 'weighted': {
        const weighted = acts.filter((a) => (a.weightKg ?? 0) > 0)
        if (weighted.length === 0) continue
        v.topWeightKg = Math.max(...weighted.map((a) => a.weightKg!))
        v.est1RM = round1(Math.max(...weighted.map((a) => epley1RM(a.weightKg!, a.reps ?? 0))))
        v.volumeKg = round1(weighted.reduce((s, a) => s + a.weightKg! * (a.reps ?? 0), 0))
        break
      }
      case 'reps': {
        const reps = acts.map((a) => a.reps ?? 0)
        if (reps.every((r) => r <= 0)) continue
        v.bestSet = Math.max(...reps)
        v.totalReps = reps.reduce((s, r) => s + r, 0)
        break
      }
      case 'distance': {
        const done = acts.filter((a) => (a.distanceM ?? 0) > 0)
        if (done.length === 0) continue
        const longest = done.reduce((a, b) => (b.distanceM! > a.distanceM! || (b.distanceM === a.distanceM && (b.durationSec ?? Infinity) < (a.durationSec ?? Infinity)) ? b : a))
        v.distanceM = longest.distanceM!
        if (longest.durationSec) v.timeSec = longest.durationSec
        break
      }
      case 'duration': {
        const dist = acts.reduce((s, a) => s + (a.distanceM ?? 0), 0)
        const watts = acts.filter((a) => (a.avgWatts ?? 0) > 0).map((a) => a.avgWatts!)
        const dur = acts.reduce((s, a) => s + (a.durationSec ?? 0), 0)
        if (dist > 0) v.distanceM = dist
        if (watts.length > 0) v.avgWatts = round1(watts.reduce((s, w) => s + w, 0) / watts.length)
        if (dur > 0) v.durationSec = dur
        if (Object.keys(v).length === 0) continue
        break
      }
      case 'hold': {
        const longest = Math.max(0, ...acts.map((a) => a.durationSec ?? 0))
        if (longest <= 0) continue
        v.longestSec = longest
        break
      }
      case 'climb': {
        const sent = acts.filter((a) => a.sent && a.grade && gradeRank(a.grade) >= 0)
        if (sent.length === 0) continue
        const top = sent.reduce((a, b) => (gradeRank(b.grade!) > gradeRank(a.grade!) ? b : a))
        v.gradeRank = gradeRank(top.grade!)
        point.grade = top.grade
        break
      }
    }
    points.push(point)
  }
  return points.sort((a, b) => a.sortKey.localeCompare(b.sortKey)).map(({ sortKey: _sortKey, ...p }) => p)
}

export interface NewRecord {
  exerciseId: string
  record: PersonalRecord
  previous: PersonalRecord // the best before this session
}

/**
 * Records set in a session that beat the exercise's previous best. Logs may
 * span several exercises (grouped by exerciseId, mode taken from the logs).
 * A record only counts as new when the exercise has earlier counting logs
 * (the very first session of an exercise sets no "new records").
 */
export function detectNewRecords(sessionLogs: SetLog[], previousLogs: SetLog[]): NewRecord[] {
  const result: NewRecord[] = []
  const exerciseIds = [...new Set(countingLogs(sessionLogs).map((l) => l.exerciseId))]
  for (const exerciseId of exerciseIds) {
    const current = sessionLogs.filter((l) => l.exerciseId === exerciseId)
    const before = previousLogs.filter((l) => l.exerciseId === exerciseId)
    if (countingLogs(before).length === 0) continue
    const mode = current[0].mode
    const prevRecords = new Map(recordsFor(mode, before).map((r) => [r.key, r]))
    for (const record of recordsFor(mode, current)) {
      const prev = prevRecords.get(record.key)
      if (!prev) continue // first time at this weight / distance: nothing to beat
      const beats = record.better === 'higher' ? record.value > prev.value : record.value < prev.value
      if (beats) result.push({ exerciseId, record, previous: prev })
    }
  }
  return result
}

export interface MaxUpdateSuggestion {
  proposedMaxKg: number
  currentMaxKg: number | null
  fromLogId: string
  weightKg: number
  reps: number
}

/**
 * Propose a new max (never applied silently) when a logged working set implies
 * a higher 1RM (Epley) than the current max. Result is rounded to the increment.
 */
export function suggestMaxUpdate(currentMaxKg: number | null, logs: SetLog[], incrementKg: number): MaxUpdateSuggestion | null {
  let best: MaxUpdateSuggestion | null = null
  for (const log of countingLogs(logs)) {
    const w = log.actual.weightKg ?? 0
    const r = log.actual.reps ?? 0
    const est = roundToIncrement(epley1RM(w, r), incrementKg)
    if (est > 0 && (!best || est > best.proposedMaxKg)) {
      best = { proposedMaxKg: est, currentMaxKg, fromLogId: log.id, weightKg: w, reps: r }
    }
  }
  if (!best) return null
  if (currentMaxKg != null && best.proposedMaxKg <= currentMaxKg) return null
  return best
}

/**
 * If every working set of the session hit its planned reps, propose +1
 * increment next time. Pass the session's logs for one exercise. Returns the
 * kg to add, or null.
 */
export function suggestIncrement(sessionLogs: SetLog[], incrementKg: number): number | null {
  const work = sessionLogs.filter((l) => !l.deletedAt && l.setType === 'work')
  if (work.length === 0) return null
  const allHit = work.every((l) => !l.skipped && (l.actual.reps ?? 0) >= (l.planned.reps ?? 0))
  return allHit && incrementKg > 0 ? incrementKg : null
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
}
