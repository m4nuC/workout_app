// Pure planner logic: calendar grid, day status (planned / done / missed),
// matching sessions to occurrences, and the "edit rule from today" split.
import { addMonths, addWeeks, differenceInCalendarWeeks, format, startOfISOWeek } from 'date-fns'
import { ruleMatches } from '@/domain/schedule'
import { addDaysToKey, fromDateKey, toDateKey } from '@/domain/format'
import type { Occurrence, ScheduleOverride, ScheduleRule, Session } from '@/domain/types'

// ---------------------------------------------------------------------------
// Months & grid

/** 'YYYY-MM' of a 'YYYY-MM-DD' key. */
export function monthKeyOf(dateKey: string): string {
  return dateKey.slice(0, 7)
}

export function isMonthKey(value: string | null | undefined): value is string {
  return !!value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)
}

/** '2026-12' + 1 → '2027-01'. */
export function addMonthsToKey(monthKey: string, n: number): string {
  return format(addMonths(fromDateKey(`${monthKey}-01`), n), 'yyyy-MM')
}

/** "December 2026" */
export function formatMonth(monthKey: string): string {
  return format(fromDateKey(`${monthKey}-01`), 'MMMM yyyy')
}

/**
 * Monday-first month grid: whole weeks (7 date keys each) covering the month,
 * padded with the adjacent months' days.
 */
export function monthGrid(monthKey: string): string[][] {
  const first = `${monthKey}-01`
  let day = toDateKey(startOfISOWeek(fromDateKey(first)))
  const next = `${addMonthsToKey(monthKey, 1)}-01`
  const weeks: string[][] = []
  while (day < next) {
    const week: string[] = []
    for (let i = 0; i < 7; i++) {
      week.push(day)
      day = addDaysToKey(day, 1)
    }
    weeks.push(week)
  }
  return weeks
}

export const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const

// ---------------------------------------------------------------------------
// Day status

/** Local day a session happened on. */
export function sessionDay(session: Pick<Session, 'startedAt'>): string {
  return toDateKey(session.startedAt)
}

export type PlanStatus = 'planned' | 'active' | 'done' | 'missed'

export interface PlannedEntry {
  occurrence: Occurrence
  status: PlanStatus
  session: Session | null // the session fulfilling it (done / active)
}

export interface DayInfo {
  date: string
  planned: PlannedEntry[]
  sessions: Session[] // sessions started that day (newest first)
  unplannedSessions: Session[] // sessions started that day not fulfilling any occurrence
}

/**
 * Match sessions to occurrences. A session fulfils an occurrence when
 * 1. its plannedDate is the occurrence date and its workout is the same, else
 * 2. its plannedDate is the occurrence date (any workout), else
 * 3. it has no plannedDate, started that day and its workout is the same.
 * Each session fulfils at most one occurrence; abandoned sessions fulfil none.
 * Unmatched occurrences are `missed` before `today`, otherwise `planned`.
 */
export function matchOccurrences(occurrences: Occurrence[], sessions: Session[], today: string): PlannedEntry[] {
  const candidates = sessions.filter((s) => !s.deletedAt && s.status !== 'abandoned')
  const used = new Set<string>()
  const matched = new Map<number, Session>()
  const passes: ((s: Session, o: Occurrence) => boolean)[] = [
    (s, o) => s.plannedDate === o.date && s.workoutId === o.workoutId,
    (s, o) => s.plannedDate === o.date,
    (s, o) => s.plannedDate === null && sessionDay(s) === o.date && s.workoutId === o.workoutId,
  ]
  // Oldest first so the first session of the day fulfils the first occurrence.
  const ordered = [...candidates].sort((a, b) => a.startedAt.localeCompare(b.startedAt))
  for (const pass of passes) {
    occurrences.forEach((o, i) => {
      if (matched.has(i)) return
      const s = ordered.find((c) => !used.has(c.id) && pass(c, o))
      if (s) {
        matched.set(i, s)
        used.add(s.id)
      }
    })
  }
  return occurrences.map((occurrence, i) => {
    const session = matched.get(i) ?? null
    const status: PlanStatus = session
      ? session.status === 'done'
        ? 'done'
        : 'active'
      : occurrence.date < today
        ? 'missed'
        : 'planned'
    return { occurrence, status, session }
  })
}

/** Per-day info for every date in `dates`. */
export function buildDays(dates: string[], occurrences: Occurrence[], sessions: Session[], today: string): Record<string, DayInfo> {
  const live = sessions.filter((s) => !s.deletedAt)
  const entries = matchOccurrences(occurrences, live, today)
  const fulfilling = new Set(entries.flatMap((e) => (e.session ? [e.session.id] : [])))
  const days: Record<string, DayInfo> = {}
  for (const date of dates) {
    const daySessions = live.filter((s) => sessionDay(s) === date).sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    days[date] = {
      date,
      planned: entries.filter((e) => e.occurrence.date === date),
      sessions: daySessions,
      unplannedSessions: daySessions.filter((s) => !fulfilling.has(s.id)),
    }
  }
  return days
}

// ---------------------------------------------------------------------------
// Overrides

export interface SkippedOccurrence {
  date: string
  ruleId: string
  workoutId: string // the rule's workout
  overrideId: string // the skip override (delete it to undo)
}

/** Rule occurrences cancelled by a skip override between from and to (inclusive). */
export function skippedOccurrences(rules: ScheduleRule[], overrides: ScheduleOverride[], from: string, to: string): SkippedOccurrence[] {
  const result: SkippedOccurrence[] = []
  const skips = overrides.filter((o) => !o.deletedAt && o.action === 'skip' && o.date >= from && o.date <= to)
  for (const skip of skips) {
    for (const rule of rules) {
      if (rule.deletedAt) continue
      if (skip.ruleId !== null && skip.ruleId !== rule.id) continue
      if (!ruleMatches(rule, skip.date)) continue
      if (result.some((r) => r.date === skip.date && r.ruleId === rule.id)) continue
      result.push({ date: skip.date, ruleId: rule.id, workoutId: rule.workoutId, overrideId: skip.id })
    }
  }
  return result.sort((a, b) => a.date.localeCompare(b.date))
}

/** Ids of overrides of `ruleId` dated on/after `fromDate` (to re-point after a rule split). */
export function overridesToRepoint(overrides: ScheduleOverride[], ruleId: string, fromDate: string): string[] {
  return overrides.filter((o) => !o.deletedAt && o.ruleId === ruleId && o.date >= fromDate).map((o) => o.id)
}

// ---------------------------------------------------------------------------
// Rules

export interface RuleDraft {
  workoutId: string
  weekdays: number[]
  intervalWeeks: number
  startDate: string
  endDate: string | null
}

export type RuleState = 'upcoming' | 'active' | 'ended'

export function ruleState(rule: Pick<ScheduleRule, 'startDate' | 'endDate'>, today: string): RuleState {
  if (rule.endDate && rule.endDate < today) return 'ended'
  if (rule.startDate > today) return 'upcoming'
  return 'active'
}

/** [4, 1] → "Mon, Thu"; all seven → "Every day". */
export function formatWeekdays(weekdays: number[]): string {
  const days = [...new Set(weekdays)].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b)
  if (days.length === 7) return 'Every day'
  return days.map((d) => WEEKDAY_LABELS[d - 1]).join(', ')
}

export function formatInterval(intervalWeeks: number): string {
  const n = Math.max(1, Math.floor(intervalWeeks))
  return n === 1 ? 'every week' : `every ${n} weeks`
}

export function validateRuleDraft(draft: RuleDraft): string | null {
  if (!draft.workoutId) return 'Pick a workout.'
  if (draft.weekdays.length === 0) return 'Pick at least one weekday.'
  if (!(draft.intervalWeeks >= 1)) return 'Repeat interval must be at least 1 week.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.startDate)) return 'Pick a start date.'
  if (draft.endDate && draft.endDate < draft.startDate) return 'End date is before the start date.'
  return null
}

/**
 * First day ≥ `from` from which a rule starting there keeps the phase of
 * `rule` (interval weeks count calendar weeks from the week of startDate).
 */
export function alignToRulePhase(rule: Pick<ScheduleRule, 'startDate' | 'intervalWeeks'>, from: string): string {
  const interval = Math.max(1, Math.floor(rule.intervalWeeks))
  if (interval === 1) return from
  const weeks = differenceInCalendarWeeks(fromDateKey(from), fromDateKey(rule.startDate), { weekStartsOn: 1 })
  const r = ((weeks % interval) + interval) % interval
  if (r === 0) return from
  return toDateKey(addWeeks(startOfISOWeek(fromDateKey(from)), interval - r))
}

export type RuleEditPlan =
  | { kind: 'noop' }
  | { kind: 'inPlace'; changes: Partial<RuleDraft> }
  | { kind: 'split'; oldEndDate: string; newRule: RuleDraft }

/**
 * Ending a rule "from today": a rule that already started keeps its past
 * (endDate = yesterday); one that starts today or later is simply deleted.
 */
export function planRuleEnd(rule: Pick<ScheduleRule, 'startDate' | 'endDate'>, today: string): { kind: 'delete' } | { kind: 'end'; endDate: string } | { kind: 'noop' } {
  if (rule.startDate >= today) return { kind: 'delete' }
  const yesterday = addDaysToKey(today, -1)
  if (rule.endDate && rule.endDate <= yesterday) return { kind: 'noop' }
  return { kind: 'end', endDate: yesterday }
}

const sameDays =(a: number[], b: number[]) => [...a].sort().join() === [...b].sort().join()

/**
 * How to apply an edit so that past days keep what was planned (SPEC §5):
 * - rule starts today or later → edit in place;
 * - only the end date changes (to yesterday or later) → edit in place;
 * - otherwise end the old rule yesterday and create a new rule from today
 *   (moved to the next "on" week when the interval and phase are kept).
 */
export function planRuleEdit(rule: ScheduleRule, draft: RuleDraft, today: string): RuleEditPlan {
  const changes: Partial<RuleDraft> = {}
  if (draft.workoutId !== rule.workoutId) changes.workoutId = draft.workoutId
  if (!sameDays(draft.weekdays, rule.weekdays)) changes.weekdays = [...draft.weekdays].sort((a, b) => a - b)
  if (draft.intervalWeeks !== rule.intervalWeeks) changes.intervalWeeks = draft.intervalWeeks
  if (draft.startDate !== rule.startDate) changes.startDate = draft.startDate
  if (draft.endDate !== rule.endDate) changes.endDate = draft.endDate
  const keys = Object.keys(changes) as (keyof RuleDraft)[]
  if (keys.length === 0) return { kind: 'noop' }
  if (rule.startDate >= today) return { kind: 'inPlace', changes }

  const yesterday = addDaysToKey(today, -1)
  if (keys.every((k) => k === 'endDate') && (draft.endDate === null || draft.endDate >= yesterday)) {
    return { kind: 'inPlace', changes }
  }

  const oldEndDate = rule.endDate && rule.endDate < yesterday ? rule.endDate : yesterday
  const requestedStart = draft.startDate > today ? draft.startDate : today
  const keepsPhase = draft.intervalWeeks === rule.intervalWeeks && draft.startDate <= today
  const startDate = keepsPhase ? alignToRulePhase(rule, requestedStart) : requestedStart
  return {
    kind: 'split',
    oldEndDate,
    newRule: {
      workoutId: draft.workoutId,
      weekdays: [...draft.weekdays].sort((a, b) => a - b),
      intervalWeeks: draft.intervalWeeks,
      startDate,
      endDate: draft.endDate,
    },
  }
}
