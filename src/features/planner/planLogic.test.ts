import { describe, expect, it } from 'vitest'
import { occurrences } from '@/domain/schedule'
import type { Occurrence, ScheduleOverride, ScheduleRule, Session } from '@/domain/types'
import {
  addMonthsToKey,
  alignToRulePhase,
  buildDays,
  formatInterval,
  formatMonth,
  formatWeekdays,
  matchOccurrences,
  monthGrid,
  overridesToRepoint,
  planRuleEdit,
  planRuleEnd,
  ruleState,
  skippedOccurrences,
  validateRuleDraft,
  type RuleDraft,
} from './planLogic'

const meta = (id: string) => ({ id, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null, dirty: 0 as const })

const rule = (values: Partial<ScheduleRule> = {}): ScheduleRule => ({
  ...meta(values.id ?? 'r1'),
  workoutId: 'wA',
  weekdays: [1, 4],
  intervalWeeks: 1,
  startDate: '2026-11-02',
  endDate: null,
  ...values,
})

const override = (values: Partial<ScheduleOverride> & Pick<ScheduleOverride, 'date' | 'action'>): ScheduleOverride => ({
  ...meta(values.id ?? `o-${values.date}-${values.action}`),
  ruleId: null,
  workoutId: null,
  ...values,
})

const session = (values: Partial<Session> & { id: string }): Session => ({
  ...meta(values.id),
  workoutId: 'wA',
  workoutName: 'A',
  items: [],
  status: 'done',
  startedAt: '2026-12-03T10:00:00',
  endedAt: '2026-12-03T11:00:00',
  plannedDate: null,
  note: '',
  player: null,
  ...values,
})

const occ = (date: string, workoutId = 'wA', ruleId: string | null = 'r1'): Occurrence => ({ date, workoutId, ruleId, overrideId: null })

describe('months', () => {
  it('adds months across years', () => {
    expect(addMonthsToKey('2026-12', 1)).toBe('2027-01')
    expect(addMonthsToKey('2026-01', -1)).toBe('2025-12')
    expect(formatMonth('2026-12')).toBe('December 2026')
  })

  it('builds a Monday-first grid of whole weeks', () => {
    const grid = monthGrid('2026-12') // 1 Dec 2026 is a Tuesday, 31 Dec a Thursday
    expect(grid).toHaveLength(5)
    expect(grid[0]).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'])
    expect(grid[4][0]).toBe('2026-12-28')
    expect(grid[4][6]).toBe('2027-01-03')
    expect(grid.every((w) => w.length === 7)).toBe(true)
  })

  it('handles a month starting on Monday and February', () => {
    expect(monthGrid('2027-02')[0][0]).toBe('2027-02-01') // Monday
    expect(monthGrid('2027-02')).toHaveLength(4)
    expect(monthGrid('2026-03')).toHaveLength(6) // starts on Sunday
  })
})

describe('matchOccurrences', () => {
  const today = '2026-12-07'

  it('marks unmatched past occurrences missed and today/future planned', () => {
    const entries = matchOccurrences([occ('2026-12-03'), occ('2026-12-07'), occ('2026-12-10')], [], today)
    expect(entries.map((e) => e.status)).toEqual(['missed', 'planned', 'planned'])
  })

  it('matches by plannedDate + workout first, then plannedDate, then start day + workout', () => {
    const s1 = session({ id: 's1', plannedDate: '2026-12-03', workoutId: 'wB', startedAt: '2026-12-04T09:00:00' })
    const s2 = session({ id: 's2', plannedDate: null, startedAt: '2026-11-30T09:00:00' })
    const s3 = session({ id: 's3', plannedDate: '2026-12-07', status: 'active', startedAt: '2026-12-07T09:00:00' })
    const entries = matchOccurrences([occ('2026-11-30'), occ('2026-12-03'), occ('2026-12-07')], [s1, s2, s3], today)
    expect(entries.map((e) => [e.status, e.session?.id])).toEqual([
      ['done', 's2'],
      ['done', 's1'],
      ['active', 's3'],
    ])
  })

  it('prefers the session with the same workout and uses each session once', () => {
    const sB = session({ id: 'sB', plannedDate: '2026-12-03', workoutId: 'wB', startedAt: '2026-12-03T08:00:00' })
    const sA = session({ id: 'sA', plannedDate: '2026-12-03', workoutId: 'wA', startedAt: '2026-12-03T18:00:00' })
    const entries = matchOccurrences([occ('2026-12-03', 'wA'), occ('2026-12-03', 'wB', null)], [sA, sB], today)
    expect(entries.map((e) => e.session?.id)).toEqual(['sA', 'sB'])
    const one = matchOccurrences([occ('2026-12-03', 'wA'), occ('2026-12-03', 'wA', null)], [sA], today)
    expect(one.map((e) => e.status)).toEqual(['done', 'missed'])
  })

  it('ignores abandoned and deleted sessions and other workouts started that day', () => {
    const abandoned = session({ id: 'x', plannedDate: '2026-12-03', status: 'abandoned' })
    const deleted = session({ id: 'y', plannedDate: '2026-12-03', deletedAt: '2026-12-05T00:00:00Z' })
    const other = session({ id: 'z', plannedDate: null, workoutId: 'wB' })
    expect(matchOccurrences([occ('2026-12-03')], [abandoned, deleted, other], today)[0].status).toBe('missed')
  })
})

describe('buildDays', () => {
  it('groups planned entries and sessions per day; unplanned sessions separated', () => {
    const planned = session({ id: 'p', plannedDate: '2026-12-03' })
    const extra = session({ id: 'e', workoutId: 'wZ', startedAt: '2026-12-03T19:00:00' })
    const days = buildDays(['2026-12-03', '2026-12-04'], [occ('2026-12-03')], [planned, extra], '2026-12-07')
    expect(days['2026-12-03'].planned[0].status).toBe('done')
    expect(days['2026-12-03'].sessions.map((s) => s.id)).toEqual(['e', 'p'])
    expect(days['2026-12-03'].unplannedSessions.map((s) => s.id)).toEqual(['e'])
    expect(days['2026-12-04']).toEqual({ date: '2026-12-04', planned: [], sessions: [], unplannedSessions: [] })
  })
})

describe('skippedOccurrences', () => {
  it('lists the rule occurrences a skip cancels (rule-specific or all-rules)', () => {
    const r1 = rule()
    const r2 = rule({ id: 'r2', workoutId: 'wB', weekdays: [4] })
    const overrides = [
      override({ id: 'k1', date: '2026-12-10', action: 'skip', ruleId: 'r1' }),
      override({ id: 'k2', date: '2026-12-17', action: 'skip', ruleId: null }),
      override({ id: 'k3', date: '2026-12-08', action: 'skip', ruleId: 'r1' }), // Tuesday: no occurrence
    ]
    expect(skippedOccurrences([r1, r2], overrides, '2026-12-01', '2026-12-31')).toEqual([
      { date: '2026-12-10', ruleId: 'r1', workoutId: 'wA', overrideId: 'k1' },
      { date: '2026-12-17', ruleId: 'r1', workoutId: 'wA', overrideId: 'k2' },
      { date: '2026-12-17', ruleId: 'r2', workoutId: 'wB', overrideId: 'k2' },
    ])
  })

  it('selects overrides to re-point', () => {
    const overrides = [
      override({ id: 'a', date: '2026-12-03', action: 'skip', ruleId: 'r1' }),
      override({ id: 'b', date: '2026-12-10', action: 'skip', ruleId: 'r1' }),
      override({ id: 'c', date: '2026-12-14', action: 'replace', ruleId: 'r1', workoutId: 'wB' }),
      override({ id: 'd', date: '2026-12-14', action: 'add', workoutId: 'wB' }),
    ]
    expect(overridesToRepoint(overrides, 'r1', '2026-12-07')).toEqual(['b', 'c'])
  })
})

describe('rules', () => {
  const today = '2026-12-07'
  const draftOf = (r: ScheduleRule, changes: Partial<RuleDraft> = {}): RuleDraft => ({
    workoutId: r.workoutId,
    weekdays: r.weekdays,
    intervalWeeks: r.intervalWeeks,
    startDate: r.startDate,
    endDate: r.endDate,
    ...changes,
  })

  it('formats and classifies rules', () => {
    expect(formatWeekdays([4, 1])).toBe('Mon, Thu')
    expect(formatWeekdays([1, 2, 3, 4, 5, 6, 7])).toBe('Every day')
    expect(formatInterval(1)).toBe('every week')
    expect(formatInterval(2)).toBe('every 2 weeks')
    expect(ruleState(rule(), today)).toBe('active')
    expect(ruleState(rule({ startDate: '2026-12-08' }), today)).toBe('upcoming')
    expect(ruleState(rule({ endDate: '2026-12-06' }), today)).toBe('ended')
  })

  it('validates drafts', () => {
    const r = rule()
    expect(validateRuleDraft(draftOf(r))).toBeNull()
    expect(validateRuleDraft(draftOf(r, { weekdays: [] }))).toMatch(/weekday/)
    expect(validateRuleDraft(draftOf(r, { workoutId: '' }))).toMatch(/workout/)
    expect(validateRuleDraft(draftOf(r, { endDate: '2026-11-01' }))).toMatch(/before/)
  })

  it('edits in place when the rule starts today or later', () => {
    const r = rule({ startDate: '2026-12-07' })
    expect(planRuleEdit(r, draftOf(r, { weekdays: [2] }), today)).toEqual({ kind: 'inPlace', changes: { weekdays: [2] } })
    expect(planRuleEdit(r, draftOf(r), today)).toEqual({ kind: 'noop' })
  })

  it('changes only the end date in place', () => {
    const r = rule()
    expect(planRuleEdit(r, draftOf(r, { endDate: '2026-12-31' }), today)).toEqual({ kind: 'inPlace', changes: { endDate: '2026-12-31' } })
  })

  it('splits a past-started rule: old ends yesterday, new starts today', () => {
    const r = rule()
    expect(planRuleEdit(r, draftOf(r, { workoutId: 'wB', weekdays: [5, 2] }), today)).toEqual({
      kind: 'split',
      oldEndDate: '2026-12-06',
      newRule: { workoutId: 'wB', weekdays: [2, 5], intervalWeeks: 1, startDate: '2026-12-07', endDate: null },
    })
  })

  it('split keeps past occurrences and changes future ones', () => {
    const r = rule()
    const plan = planRuleEdit(r, draftOf(r, { workoutId: 'wB' }), today)
    if (plan.kind !== 'split') throw new Error('expected split')
    const old = { ...r, endDate: plan.oldEndDate }
    const next = rule({ id: 'r2', ...plan.newRule })
    const before = occurrences([r], [], '2026-11-02', '2026-12-06')
    const after = occurrences([old, next], [], '2026-11-02', '2026-12-20')
    expect(after.filter((o) => o.date < today)).toEqual(before)
    expect(after.filter((o) => o.date >= today).map((o) => [o.date, o.workoutId])).toEqual([
      ['2026-12-07', 'wB'],
      ['2026-12-10', 'wB'],
      ['2026-12-14', 'wB'],
      ['2026-12-17', 'wB'],
    ])
  })

  it('keeps the phase of an every-N-weeks rule', () => {
    // Every 2 weeks from Mon 2 Nov: on-weeks 2 Nov, 16 Nov, 30 Nov, 14 Dec. 7 Dec is an off week.
    const r = rule({ intervalWeeks: 2 })
    expect(alignToRulePhase(r, '2026-12-07')).toBe('2026-12-14')
    expect(alignToRulePhase(r, '2026-12-02')).toBe('2026-12-02')
    const plan = planRuleEdit(r, draftOf(r, { workoutId: 'wB' }), today)
    expect(plan).toMatchObject({ kind: 'split', newRule: { startDate: '2026-12-14' } })
    // Changing the interval restarts the phase today.
    expect(planRuleEdit(r, draftOf(r, { intervalWeeks: 3 }), today)).toMatchObject({ kind: 'split', newRule: { startDate: '2026-12-07' } })
  })

  it('ends or deletes a rule from today', () => {
    expect(planRuleEnd(rule(), today)).toEqual({ kind: 'end', endDate: '2026-12-06' })
    expect(planRuleEnd(rule({ startDate: '2026-12-07' }), today)).toEqual({ kind: 'delete' })
    expect(planRuleEnd(rule({ endDate: '2026-12-01' }), today)).toEqual({ kind: 'noop' })
  })
})
