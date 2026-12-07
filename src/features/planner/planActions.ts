// Planner writes: one-day overrides and rule edits, through the repositories.
import { createOverride, createRule, deleteOverride, deleteRule, getRule, listOverrides, updateOverride, updateRule } from '@/db'
import type { Occurrence, ScheduleRule } from '@/domain/types'
import { overridesToRepoint, planRuleEdit, planRuleEnd, type RuleDraft } from './planLogic'

/** Skip one planned occurrence. A one-off (add override) is removed instead. */
export async function skipOccurrence(occ: Occurrence): Promise<void> {
  if (occ.ruleId === null) {
    if (occ.overrideId) await deleteOverride(occ.overrideId)
    return
  }
  await createOverride({ date: occ.date, ruleId: occ.ruleId, action: 'skip', workoutId: null })
}

/** Plan another workout instead of this occurrence (that day only). */
export async function replaceOccurrence(occ: Occurrence, workoutId: string): Promise<void> {
  if (occ.overrideId) {
    // One-off add, or an existing replace: change its workout.
    await updateOverride(occ.overrideId, { workoutId })
    return
  }
  await createOverride({ date: occ.date, ruleId: occ.ruleId, action: 'replace', workoutId })
}

/**
 * Move an occurrence to another date: skip on the original date + add on the
 * new one. A one-off is simply re-dated — unless it lands back on a day where
 * a rule's occurrence of the same workout was skipped (i.e. a move is being
 * undone), in which case the skip and the one-off cancel out.
 */
export async function moveOccurrence(occ: Occurrence, newDate: string): Promise<void> {
  if (newDate === occ.date) return
  if (occ.ruleId === null) {
    if (!occ.overrideId) return
    for (const o of await listOverrides({ from: newDate, to: newDate })) {
      if (o.action !== 'skip' || !o.ruleId) continue
      const rule = await getRule(o.ruleId)
      if (rule && rule.workoutId === occ.workoutId) {
        await deleteOverride(o.id)
        await deleteOverride(occ.overrideId)
        return
      }
    }
    await updateOverride(occ.overrideId, { date: newDate })
    return
  }
  await createOverride({ date: occ.date, ruleId: occ.ruleId, action: 'skip', workoutId: null })
  await createOverride({ date: newDate, ruleId: null, action: 'add', workoutId: occ.workoutId })
}

/** Plan a one-off workout on a date. */
export async function addOneOff(date: string, workoutId: string): Promise<void> {
  await createOverride({ date, ruleId: null, action: 'add', workoutId })
}

/** Undo a skip / replace override. */
export async function undoOverride(overrideId: string): Promise<void> {
  await deleteOverride(overrideId)
}

export async function createRuleFromDraft(draft: RuleDraft): Promise<ScheduleRule> {
  return createRule({ ...draft, weekdays: [...draft.weekdays].sort((a, b) => a - b) })
}

/**
 * Apply an edit from today onward (see planRuleEdit). On a split, overrides of
 * the old rule from the new start date on are re-pointed to the new rule so
 * skips / replacements already made for future days keep applying.
 * Returns the id of the rule now carrying the edit.
 */
export async function applyRuleEdit(ruleId: string, draft: RuleDraft, today: string): Promise<string> {
  const rule = await getRule(ruleId)
  if (!rule) throw new Error(`Rule ${ruleId} not found`)
  const plan = planRuleEdit(rule, draft, today)
  if (plan.kind === 'noop') return rule.id
  if (plan.kind === 'inPlace') {
    await updateRule(rule.id, plan.changes)
    return rule.id
  }
  await updateRule(rule.id, { endDate: plan.oldEndDate })
  const created = await createRule(plan.newRule)
  const overrides = await listOverrides({ from: today })
  for (const id of overridesToRepoint(overrides, rule.id, today)) await updateOverride(id, { ruleId: created.id })
  return created.id
}

/** End a rule from today on (past kept), or delete it if it has not started. */
export async function endRule(ruleId: string, today: string): Promise<void> {
  const rule = await getRule(ruleId)
  if (!rule) return
  const plan = planRuleEnd(rule, today)
  if (plan.kind === 'delete') await deleteRule(rule.id)
  else if (plan.kind === 'end') await updateRule(rule.id, { endDate: plan.endDate })
}

/** Delete a rule entirely (its past planned days disappear too). */
export async function removeRule(ruleId: string): Promise<void> {
  await deleteRule(ruleId)
}
