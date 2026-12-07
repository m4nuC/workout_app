// Expand recurring rules + one-day overrides into dated occurrences. SPEC §5.
import { differenceInCalendarWeeks, getISODay } from 'date-fns'
import { addDaysToKey, fromDateKey } from './format'
import type { Occurrence, ScheduleOverride, ScheduleRule } from './types'

/** True when the rule has an occurrence on that day (ignoring overrides). */
export function ruleMatches(rule: ScheduleRule, date: string): boolean {
  if (rule.deletedAt) return false
  if (date < rule.startDate) return false
  if (rule.endDate && date > rule.endDate) return false
  const d = fromDateKey(date)
  if (!rule.weekdays.includes(getISODay(d))) return false
  const interval = Math.max(1, Math.floor(rule.intervalWeeks))
  const weeks = differenceInCalendarWeeks(d, fromDateKey(rule.startDate), { weekStartsOn: 1 })
  return weeks % interval === 0
}

/**
 * Occurrences between `from` and `to` (inclusive 'YYYY-MM-DD'), sorted by date.
 * - Interval weeks count calendar weeks (Mon–Sun) from the week of startDate.
 * - skip: removes the occurrence of `ruleId` that day (ruleId null = every rule occurrence that day).
 * - replace: swaps the workout of the occurrence of `ruleId` (null = every rule occurrence) that day.
 * - add: one-off occurrence (ruleId null in the result).
 * Soft-deleted rules/overrides are ignored.
 */
export function occurrences(
  rules: ScheduleRule[],
  overrides: ScheduleOverride[],
  from: string,
  to: string,
): Occurrence[] {
  const result: Occurrence[] = []
  const liveRules = rules.filter((r) => !r.deletedAt)
  const liveOverrides = overrides.filter((o) => !o.deletedAt && o.date >= from && o.date <= to)

  for (let date = from; date <= to; date = addDaysToKey(date, 1)) {
    const dayOverrides = liveOverrides.filter((o) => o.date === date)
    for (const rule of liveRules) {
      if (!ruleMatches(rule, date)) continue
      const concerns = (o: ScheduleOverride) => o.ruleId === null || o.ruleId === rule.id
      if (dayOverrides.some((o) => o.action === 'skip' && concerns(o))) continue
      const replace = dayOverrides.find((o) => o.action === 'replace' && o.workoutId && concerns(o))
      result.push({
        date,
        workoutId: replace?.workoutId ?? rule.workoutId,
        ruleId: rule.id,
        overrideId: replace?.id ?? null,
      })
    }
    for (const o of dayOverrides) {
      if (o.action === 'add' && o.workoutId) {
        result.push({ date, workoutId: o.workoutId, ruleId: null, overrideId: o.id })
      }
    }
  }
  return result
}
