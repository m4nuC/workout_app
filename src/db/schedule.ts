import { useLiveQuery } from 'dexie-react-hooks'
import { occurrences } from '../domain/schedule'
import type { Occurrence, RowData, ScheduleOverride, ScheduleRule } from '../domain/types'
import { db } from './db'
import { getRow, insertRow, listRows, softDeleteRow, updateRow } from './repo'
import type { DateRange } from './sessions'

// Rules
export async function listRules(): Promise<ScheduleRule[]> {
  return (await listRows(db.scheduleRules)).sort((a, b) => a.startDate.localeCompare(b.startDate))
}
export function getRule(id: string | null | undefined): Promise<ScheduleRule | undefined> {
  return getRow(db.scheduleRules, id)
}
export function createRule(input: RowData<ScheduleRule> & { id?: string }): Promise<ScheduleRule> {
  return insertRow(db.scheduleRules, input)
}
export function updateRule(id: string, changes: Partial<RowData<ScheduleRule>>): Promise<void> {
  return updateRow(db.scheduleRules, id, changes)
}
export function deleteRule(id: string): Promise<void> {
  return softDeleteRow(db.scheduleRules, id)
}

// Overrides (skip / replace / add for one day)
export async function listOverrides(range: DateRange = {}): Promise<ScheduleOverride[]> {
  return (await listRows(db.scheduleOverrides))
    .filter((o) => (!range.from || o.date >= range.from) && (!range.to || o.date <= range.to))
    .sort((a, b) => a.date.localeCompare(b.date))
}
export function createOverride(input: RowData<ScheduleOverride> & { id?: string }): Promise<ScheduleOverride> {
  return insertRow(db.scheduleOverrides, input)
}
export function updateOverride(id: string, changes: Partial<RowData<ScheduleOverride>>): Promise<void> {
  return updateRow(db.scheduleOverrides, id, changes)
}
export function deleteOverride(id: string): Promise<void> {
  return softDeleteRow(db.scheduleOverrides, id)
}

/** Planned workouts between two dates (inclusive), rules + overrides applied. */
export async function listOccurrences(from: string, to: string): Promise<Occurrence[]> {
  const [rules, overrides] = await Promise.all([listRules(), listOverrides({ from, to })])
  return occurrences(rules, overrides, from, to)
}

export function useRules(): ScheduleRule[] | undefined {
  return useLiveQuery(listRules, [])
}
export function useRule(id: string | null | undefined): ScheduleRule | undefined {
  return useLiveQuery(() => getRule(id), [id])
}
export function useOverrides(range: DateRange = {}): ScheduleOverride[] | undefined {
  return useLiveQuery(() => listOverrides(range), [range.from, range.to])
}
export function useOccurrences(from: string, to: string): Occurrence[] | undefined {
  return useLiveQuery(() => listOccurrences(from, to), [from, to])
}
