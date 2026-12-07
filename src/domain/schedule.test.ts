import { describe, expect, it } from 'vitest'
import { occurrences, ruleMatches } from './schedule'
import type { ScheduleOverride, ScheduleRule } from './types'

const meta = { createdAt: '', updatedAt: '', deletedAt: null, dirty: 0 as const }
const rule = (values: Partial<ScheduleRule> = {}): ScheduleRule => ({
  ...meta,
  id: 'r1',
  workoutId: 'A',
  weekdays: [1, 4], // Mon, Thu
  intervalWeeks: 1,
  startDate: '2026-12-07', // a Monday
  endDate: null,
  ...values,
})
let n = 0
const override = (values: Partial<ScheduleOverride> & Pick<ScheduleOverride, 'date' | 'action'>): ScheduleOverride => ({
  ...meta,
  id: `o${++n}`,
  ruleId: 'r1',
  workoutId: null,
  ...values,
})
const dates = (o: { date: string }[]) => o.map((x) => x.date)

describe('occurrences — recurring rules', () => {
  it('expands weekdays (ISO 1=Mon … 7=Sun) within the range', () => {
    const occ = occurrences([rule()], [], '2026-12-07', '2026-12-20')
    expect(dates(occ)).toEqual(['2026-12-07', '2026-12-10', '2026-12-14', '2026-12-17'])
    expect(occ[0]).toEqual({ date: '2026-12-07', workoutId: 'A', ruleId: 'r1', overrideId: null })
  })

  it('handles Sunday as 7', () => {
    expect(dates(occurrences([rule({ weekdays: [7] })], [], '2026-12-07', '2026-12-20'))).toEqual(['2026-12-13', '2026-12-20'])
  })

  it('does nothing before the start date and stops after the end date (inclusive)', () => {
    const r = rule({ startDate: '2026-12-10', endDate: '2026-12-17' })
    expect(dates(occurrences([r], [], '2026-12-01', '2026-12-31'))).toEqual(['2026-12-10', '2026-12-14', '2026-12-17'])
  })

  it('every 2 weeks counts calendar weeks from the start week', () => {
    // start on a Thursday: its week (Mon 7 Dec) is week 0, so Mon 7 Dec is before start,
    // Thu 10 Dec is on, week of 14 Dec is off, week of 21 Dec is on.
    const r = rule({ startDate: '2026-12-10', intervalWeeks: 2 })
    expect(dates(occurrences([r], [], '2026-12-01', '2027-01-03'))).toEqual(['2026-12-10', '2026-12-21', '2026-12-24'])
  })

  it('every 3 weeks', () => {
    const r = rule({ weekdays: [1], intervalWeeks: 3 })
    expect(dates(occurrences([r], [], '2026-12-07', '2027-01-31'))).toEqual(['2026-12-07', '2026-12-28', '2027-01-18'])
  })

  it('crosses DST changes and year ends without drifting', () => {
    const r = rule({ weekdays: [7], startDate: '2026-03-01' })
    const occ = occurrences([r], [], '2026-03-20', '2026-04-05')
    expect(dates(occ)).toEqual(['2026-03-22', '2026-03-29', '2026-04-05'])
  })

  it('merges several rules sorted by date', () => {
    const occ = occurrences([rule({ id: 'r1', weekdays: [4] }), rule({ id: 'r2', workoutId: 'B', weekdays: [2] })], [], '2026-12-07', '2026-12-13')
    expect(occ.map((o) => [o.date, o.workoutId])).toEqual([
      ['2026-12-08', 'B'],
      ['2026-12-10', 'A'],
    ])
  })

  it('ignores soft-deleted rules', () => {
    expect(occurrences([rule({ deletedAt: '2026-12-01T00:00:00Z' })], [], '2026-12-07', '2026-12-20')).toEqual([])
  })

  it('ruleMatches agrees with occurrences', () => {
    expect(ruleMatches(rule(), '2026-12-10')).toBe(true)
    expect(ruleMatches(rule(), '2026-12-09')).toBe(false)
    expect(ruleMatches(rule(), '2026-12-03')).toBe(false) // before start
  })
})

describe('occurrences — overrides', () => {
  it('skip removes one occurrence, the rule and other days untouched', () => {
    const o = override({ date: '2026-12-10', action: 'skip' })
    expect(dates(occurrences([rule()], [o], '2026-12-07', '2026-12-14'))).toEqual(['2026-12-07', '2026-12-14'])
  })

  it('skip for another rule does not apply', () => {
    const o = override({ date: '2026-12-10', action: 'skip', ruleId: 'other' })
    expect(dates(occurrences([rule()], [o], '2026-12-07', '2026-12-10'))).toEqual(['2026-12-07', '2026-12-10'])
  })

  it('replace swaps the workout and reports the override', () => {
    const o = override({ date: '2026-12-10', action: 'replace', workoutId: 'B' })
    const occ = occurrences([rule()], [o], '2026-12-07', '2026-12-10')
    expect(occ).toEqual([
      { date: '2026-12-07', workoutId: 'A', ruleId: 'r1', overrideId: null },
      { date: '2026-12-10', workoutId: 'B', ruleId: 'r1', overrideId: o.id },
    ])
  })

  it('add creates a one-off occurrence (ruleId null)', () => {
    const o = override({ date: '2026-12-08', action: 'add', ruleId: null, workoutId: 'C' })
    const occ = occurrences([], [o], '2026-12-07', '2026-12-10')
    expect(occ).toEqual([{ date: '2026-12-08', workoutId: 'C', ruleId: null, overrideId: o.id }])
  })

  it('move = skip on the original date + add on the new date', () => {
    const skip = override({ date: '2026-12-10', action: 'skip' })
    const add = override({ date: '2026-12-11', action: 'add', workoutId: 'A' })
    const occ = occurrences([rule()], [skip, add], '2026-12-07', '2026-12-13')
    expect(occ.map((o) => [o.date, o.ruleId])).toEqual([
      ['2026-12-07', 'r1'],
      ['2026-12-11', null],
    ])
  })

  it('ignores overrides outside the range or soft-deleted', () => {
    const deleted = override({ date: '2026-12-10', action: 'skip', deletedAt: '2026-12-01T00:00:00Z' })
    const outside = override({ date: '2026-12-30', action: 'add', workoutId: 'B', ruleId: null })
    expect(dates(occurrences([rule()], [deleted, outside], '2026-12-07', '2026-12-10'))).toEqual(['2026-12-07', '2026-12-10'])
  })

  it('a skip with ruleId null skips every rule occurrence that day but keeps one-off adds', () => {
    const skipAll = override({ date: '2026-12-10', action: 'skip', ruleId: null })
    const add = override({ date: '2026-12-10', action: 'add', ruleId: null, workoutId: 'C' })
    const occ = occurrences([rule(), rule({ id: 'r2', workoutId: 'B' })], [skipAll, add], '2026-12-10', '2026-12-10')
    expect(occ.map((o) => o.workoutId)).toEqual(['C'])
  })
})
