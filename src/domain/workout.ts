// Small helpers to create and walk workout items.
import type { Block, Group, PlannedSet, SetType, SetValues, WorkoutItem } from './types'

/** Random uuid v4 (rows, blocks, groups, sets). */
export function newId(): string {
  return crypto.randomUUID()
}

export function newPlannedSet(type: SetType = 'work', values: Partial<PlannedSet> = {}): PlannedSet {
  return { ...values, id: newId(), type }
}

export function newBlock(exerciseId: string, values: Partial<Omit<Block, 'kind'>> = {}): Block {
  return {
    note: '',
    sets: [],
    restBetweenSetsSec: 90,
    restAfterSec: 120,
    activeRest: false,
    restIntensity: '',
    progression: null,
    ...values,
    kind: 'block',
    id: values.id ?? newId(),
    exerciseId,
  }
}

export function newGroup(values: Partial<Omit<Group, 'kind'>> = {}): Group {
  return {
    name: 'Superset',
    rounds: 3,
    restBetweenRoundsSec: 90,
    blocks: [],
    ...values,
    kind: 'group',
    id: values.id ?? newId(),
  }
}

/** Every block of the workout in order (group blocks included). */
export function allBlocks(items: WorkoutItem[]): Block[] {
  return items.flatMap((item) => (item.kind === 'group' ? item.blocks : [item]))
}

/** Deep copy with fresh ids for groups, blocks and sets (duplicate workout/block). */
export function cloneItems(items: WorkoutItem[]): WorkoutItem[] {
  return items.map((item) => (item.kind === 'group' ? cloneGroup(item) : cloneBlock(item)))
}

export function cloneBlock(block: Block): Block {
  return {
    ...structuredClone(block),
    id: newId(),
    sets: block.sets.map((s) => ({ ...s, id: newId() })),
  }
}

export function cloneGroup(group: Group): Group {
  return { ...structuredClone(group), id: newId(), blocks: group.blocks.map(cloneBlock) }
}

/** Values of a planned set as recorded values (used to prefill results). */
export function plannedToValues(set: PlannedSet): SetValues {
  const v: SetValues = {}
  if (set.reps !== undefined) v.reps = set.reps
  if (set.weightKg !== undefined) v.weightKg = set.weightKg
  if (set.durationSec !== undefined) v.durationSec = set.durationSec
  if (set.distanceM !== undefined) v.distanceM = set.distanceM
  if (set.intensity !== undefined) v.intensity = set.intensity
  if (set.grade !== undefined) v.grade = set.grade
  if (set.attempts !== undefined) v.attempts = set.attempts
  return v
}
