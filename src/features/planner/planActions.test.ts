import { beforeEach, describe, expect, it } from 'vitest'
import { createRule, listOccurrences, listOverrides, listRules } from '@/db'
import { resetDb } from '@/test/db'
import { addOneOff, applyRuleEdit, endRule, moveOccurrence, replaceOccurrence, skipOccurrence, undoOverride } from './planActions'

beforeEach(resetDb)

const baseRule = { workoutId: 'wA', weekdays: [1, 4], intervalWeeks: 1, startDate: '2026-11-02', endDate: null }
const plan = async (from: string, to: string) => (await listOccurrences(from, to)).map((o) => `${o.date}:${o.workoutId}`)

describe('occurrence overrides', () => {
  it('skips, replaces, moves and undoes rule occurrences', async () => {
    const r = await createRule(baseRule)
    const [thu, mon] = (await listOccurrences('2026-12-10', '2026-12-14'))
    await skipOccurrence(thu)
    await replaceOccurrence(mon, 'wB')
    expect(await plan('2026-12-10', '2026-12-14')).toEqual(['2026-12-14:wB'])

    const [replaced] = await listOccurrences('2026-12-14', '2026-12-14')
    await replaceOccurrence(replaced, 'wC') // updates the existing replace
    expect(await plan('2026-12-14', '2026-12-14')).toEqual(['2026-12-14:wC'])

    const [thu17] = await listOccurrences('2026-12-17', '2026-12-17')
    await moveOccurrence(thu17, '2026-12-19')
    expect(await plan('2026-12-17', '2026-12-19')).toEqual(['2026-12-19:wA'])
    const overrides = await listOverrides({ from: '2026-12-17', to: '2026-12-19' })
    expect(overrides.map((o) => [o.date, o.action, o.ruleId])).toEqual([
      ['2026-12-17', 'skip', r.id],
      ['2026-12-19', 'add', null],
    ])

    // Moving it back onto its original day undoes the move entirely.
    const [sat19] = await listOccurrences('2026-12-19', '2026-12-19')
    await moveOccurrence(sat19, '2026-12-17')
    expect(await plan('2026-12-17', '2026-12-19')).toEqual(['2026-12-17:wA'])
    expect(await listOverrides({ from: '2026-12-17', to: '2026-12-19' })).toEqual([])

    const skip = (await listOverrides({ from: '2026-12-10', to: '2026-12-10' }))[0]
    await undoOverride(skip.id)
    expect(await plan('2026-12-10', '2026-12-10')).toEqual(['2026-12-10:wA'])
  })

  it('re-dates, replaces and removes one-offs', async () => {
    await addOneOff('2026-12-08', 'wA')
    let [o] = await listOccurrences('2026-12-08', '2026-12-08')
    await replaceOccurrence(o, 'wB')
    ;[o] = await listOccurrences('2026-12-08', '2026-12-08')
    await moveOccurrence(o, '2026-12-09')
    expect(await plan('2026-12-08', '2026-12-09')).toEqual(['2026-12-09:wB'])
    expect(await listOverrides()).toHaveLength(1)
    ;[o] = await listOccurrences('2026-12-09', '2026-12-09')
    await skipOccurrence(o)
    expect(await plan('2026-12-01', '2026-12-31')).toEqual([])
  })
})

describe('rule edits', () => {
  it('splits a past rule, keeps the past and re-points future overrides', async () => {
    const r = await createRule(baseRule)
    const [thu10] = await listOccurrences('2026-12-10', '2026-12-10')
    await skipOccurrence(thu10)
    const [mon30] = await listOccurrences('2026-11-30', '2026-11-30')
    await replaceOccurrence(mon30, 'wPast')
    const before = await plan('2026-11-02', '2026-12-06')

    const newId = await applyRuleEdit(r.id, { ...baseRule, workoutId: 'wB' }, '2026-12-07')
    expect(newId).not.toBe(r.id)
    const rules = await listRules()
    expect(rules.map((x) => [x.workoutId, x.startDate, x.endDate])).toEqual([
      ['wA', '2026-11-02', '2026-12-06'],
      ['wB', '2026-12-07', null],
    ])
    expect(await plan('2026-11-02', '2026-12-06')).toEqual(before)
    expect(await plan('2026-12-07', '2026-12-14')).toEqual(['2026-12-07:wB', '2026-12-14:wB']) // 10 Dec still skipped
    const overrides = await listOverrides()
    expect(overrides.find((o) => o.date === '2026-11-30')?.ruleId).toBe(r.id)
    expect(overrides.find((o) => o.date === '2026-12-10')?.ruleId).toBe(newId)
  })

  it('edits in place when the rule has not started; ends or deletes', async () => {
    const future = await createRule({ ...baseRule, startDate: '2026-12-07' })
    expect(await applyRuleEdit(future.id, { ...baseRule, startDate: '2026-12-07', weekdays: [2] }, '2026-12-07')).toBe(future.id)
    expect((await listRules()).map((x) => x.weekdays)).toEqual([[2]])
    await endRule(future.id, '2026-12-07')
    expect(await listRules()).toEqual([])

    const past = await createRule(baseRule)
    await endRule(past.id, '2026-12-07')
    expect((await listRules())[0].endDate).toBe('2026-12-06')
  })
})
