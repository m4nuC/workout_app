// Pure editing logic for the workout builder: items (blocks + groups), sets,
// weighted progression and summaries. Every function returns new objects and
// never mutates its input. Unit-tested in editorModel.test.ts.
import {
  applyPreset,
  cloneBlock,
  cloneGroup,
  defaultConfig,
  formatDistance,
  formatDuration,
  formatWeight,
  generateSets,
  newBlock,
  newGroup,
  newId,
  newPlannedSet,
  workingTargets,
  type Block,
  type Exercise,
  type Group,
  type PlannedSet,
  type PresetId,
  type ProgressionConfig,
  type ProgressionScheme,
  type TrackingMode,
  type WorkoutItem,
} from '@/domain'

/** The exercise fields the editor needs. */
export type ExerciseLite = Pick<Exercise, 'id' | 'name' | 'mode' | 'maxWeightKg' | 'loadIncrementKg'>
export type ExerciseMap = Record<string, ExerciseLite | undefined>

// ---------------------------------------------------------------- new blocks

/** Default planned sets for a fresh block of the given mode. */
export function defaultSetsFor(mode: TrackingMode): PlannedSet[] {
  const many = (n: number, values: Partial<PlannedSet>) => Array.from({ length: n }, () => newPlannedSet('work', values))
  switch (mode) {
    case 'weighted':
      return many(3, { reps: 8 })
    case 'reps':
      return many(3, { reps: 10 })
    case 'distance':
      return many(1, { distanceM: 1000 })
    case 'duration':
      return many(1, { durationSec: 600 })
    case 'hold':
      return many(3, { durationSec: 30 })
    case 'climb':
      return many(1, { grade: '', attempts: 3 })
  }
}

/** A new block for an exercise; weighted ones start with a flat progression computed from the max. */
export function newBlockFor(exercise: ExerciseLite): Block {
  if (exercise.mode === 'weighted') {
    const progression = defaultConfig('flat')
    return newBlock(exercise.id, {
      progression,
      sets: generateSets(progression, exercise.maxWeightKg, exercise.loadIncrementKg),
    })
  }
  return newBlock(exercise.id, { sets: defaultSetsFor(exercise.mode) })
}

// ---------------------------------------------------------------- lookups

export interface ItemLocation {
  /** Index of the top-level item (the block itself, or its group). */
  index: number
  /** Group containing the block, when nested. */
  group: Group | null
  /** Index inside the group (nested blocks only). */
  innerIndex: number
}

export function locate(items: WorkoutItem[], id: string): ItemLocation | null {
  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    if (item.id === id) return { index: i, group: null, innerIndex: -1 }
    if (item.kind === 'group') {
      const j = item.blocks.findIndex((b) => b.id === id)
      if (j >= 0) return { index: i, group: item, innerIndex: j }
    }
  }
  return null
}

export function findItem(items: WorkoutItem[], id: string | null | undefined): WorkoutItem | null {
  if (!id) return null
  const loc = locate(items, id)
  if (!loc) return null
  return loc.group ? loc.group.blocks[loc.innerIndex] : items[loc.index]
}

// ---------------------------------------------------------------- item ops

/** Apply `fn` to the block with this id (top-level or inside a group). */
export function updateBlock(items: WorkoutItem[], blockId: string, fn: (b: Block) => Block): WorkoutItem[] {
  let changed = false
  const next = items.map((item) => {
    if (item.kind === 'block') {
      if (item.id !== blockId) return item
      changed = true
      return fn(item)
    }
    if (!item.blocks.some((b) => b.id === blockId)) return item
    changed = true
    return { ...item, blocks: item.blocks.map((b) => (b.id === blockId ? fn(b) : b)) }
  })
  return changed ? next : items
}

export function updateGroup(items: WorkoutItem[], groupId: string, fn: (g: Group) => Group): WorkoutItem[] {
  return items.map((item) => (item.kind === 'group' && item.id === groupId ? fn(item) : item))
}

/** Append a block at the end of the workout. */
export function addBlock(items: WorkoutItem[], block: Block): WorkoutItem[] {
  return [...items, block]
}

/** Remove a block (anywhere) or a group. A group left without blocks disappears. */
export function removeItem(items: WorkoutItem[], id: string): WorkoutItem[] {
  const loc = locate(items, id)
  if (!loc) return items
  if (!loc.group) return items.filter((_, i) => i !== loc.index)
  const blocks = loc.group.blocks.filter((b) => b.id !== id)
  if (blocks.length === 0) return items.filter((_, i) => i !== loc.index)
  return items.map((item, i) => (i === loc.index ? { ...loc.group!, blocks } : item))
}

/** Insert a copy (fresh ids) right after the original, in the same container. */
export function duplicateItem(items: WorkoutItem[], id: string): { items: WorkoutItem[]; newId: string | null } {
  const loc = locate(items, id)
  if (!loc) return { items, newId: null }
  if (!loc.group) {
    const original = items[loc.index]
    const copy = original.kind === 'group' ? cloneGroup(original) : cloneBlock(original)
    return { items: insertAt(items, loc.index + 1, copy), newId: copy.id }
  }
  const copy = cloneBlock(loc.group.blocks[loc.innerIndex])
  const group = { ...loc.group, blocks: insertAt(loc.group.blocks, loc.innerIndex + 1, copy) }
  return { items: items.map((item, i) => (i === loc.index ? group : item)), newId: copy.id }
}

/** Move one step up (-1) or down (+1) within its container. No-op at the ends. */
export function moveItem(items: WorkoutItem[], id: string, dir: -1 | 1): WorkoutItem[] {
  const loc = locate(items, id)
  if (!loc) return items
  if (!loc.group) {
    const to = loc.index + dir
    return to < 0 || to >= items.length ? items : arrayMove(items, loc.index, to)
  }
  const to = loc.innerIndex + dir
  if (to < 0 || to >= loc.group.blocks.length) return items
  const group = { ...loc.group, blocks: arrayMove(loc.group.blocks, loc.innerIndex, to) }
  return items.map((item, i) => (i === loc.index ? group : item))
}

/** Can `moveItem(items, id, dir)` move anything? */
export function canMove(items: WorkoutItem[], id: string, dir: -1 | 1): boolean {
  return moveItem(items, id, dir) !== items
}

/**
 * Drag & drop: move `activeId` to the position of `overId`. Both must be in
 * the same container (top level, or the same group); otherwise no-op.
 */
export function reorder(items: WorkoutItem[], activeId: string, overId: string): WorkoutItem[] {
  if (activeId === overId) return items
  const a = locate(items, activeId)
  const o = locate(items, overId)
  if (!a || !o) return items
  if (!a.group && !o.group) return arrayMove(items, a.index, o.index)
  if (a.group && o.group && a.group.id === o.group.id) {
    const group = { ...a.group, blocks: arrayMove(a.group.blocks, a.innerIndex, o.innerIndex) }
    return items.map((item, i) => (i === a.index ? group : item))
  }
  return items
}

/** Is there a top-level item right after this top-level item to group with? */
export function canGroupWithNext(items: WorkoutItem[], id: string): boolean {
  const i = items.findIndex((item) => item.id === id)
  return i >= 0 && i < items.length - 1
}

/**
 * Group a top-level item with the next one: block+block → new superset;
 * block+group / group+block / group+group → one group (the existing group's
 * settings win, the first group's if both).
 */
export function groupWithNext(items: WorkoutItem[], id: string): { items: WorkoutItem[]; groupId: string | null } {
  const i = items.findIndex((item) => item.id === id)
  if (i < 0 || i >= items.length - 1) return { items, groupId: null }
  const a = items[i]
  const b = items[i + 1]
  const blocksOf = (item: WorkoutItem) => (item.kind === 'group' ? item.blocks : [item])
  const base = a.kind === 'group' ? a : b.kind === 'group' ? b : newGroup({ rounds: 3, restBetweenRoundsSec: 90 })
  const group: Group = { ...base, blocks: [...blocksOf(a), ...blocksOf(b)] }
  return { items: [...items.slice(0, i), group, ...items.slice(i + 2)], groupId: group.id }
}

/** Dissolve a group: its blocks take its place. */
export function ungroup(items: WorkoutItem[], groupId: string): WorkoutItem[] {
  return items.flatMap((item) => (item.kind === 'group' && item.id === groupId ? item.blocks : [item]))
}

/** Take a block out of its group; it lands right after the group. Groups left empty disappear. */
export function removeFromGroup(items: WorkoutItem[], blockId: string): WorkoutItem[] {
  const loc = locate(items, blockId)
  if (!loc?.group) return items
  const block = loc.group.blocks[loc.innerIndex]
  const rest = loc.group.blocks.filter((b) => b.id !== blockId)
  const replacement: WorkoutItem[] = rest.length > 0 ? [{ ...loc.group, blocks: rest }, block] : [block]
  return [...items.slice(0, loc.index), ...replacement, ...items.slice(loc.index + 1)]
}

// ---------------------------------------------------------------- sets

/** Add a set copying the last one's values (or the mode defaults). */
export function addSet(block: Block, mode: TrackingMode): Block {
  const last = block.sets[block.sets.length - 1]
  const set = last ? { ...stripMeta(last), id: newId(), type: last.type === 'cooldown' ? 'work' : last.type } : defaultSetsFor(mode)[0]
  return { ...block, sets: [...block.sets, set as PlannedSet] }
}

export function duplicateSet(block: Block, setId: string): Block {
  const i = block.sets.findIndex((s) => s.id === setId)
  if (i < 0) return block
  return { ...block, sets: insertAt(block.sets, i + 1, { ...block.sets[i], id: newId() }) }
}

export function removeSet(block: Block, setId: string): Block {
  return { ...block, sets: block.sets.filter((s) => s.id !== setId) }
}

/** Patch a set; `undefined` values remove the field. */
export function updateSet(block: Block, setId: string, changes: Partial<PlannedSet>): Block {
  return {
    ...block,
    sets: block.sets.map((s) => (s.id === setId ? stripUndefined({ ...s, ...changes }) : s)),
  }
}

/** Apply an interval preset (4×4, Tabata, EMOM). */
export function applyIntervalPreset(block: Block, id: PresetId, minutes?: number): Block {
  return applyPreset(block, id, minutes ? { minutes } : undefined)
}

// ---------------------------------------------------------------- progression

/** Recompute a progression block's sets from its config and the exercise's max/increment. */
export function regenerate(block: Block, exercise: ExerciseLite | undefined): Block {
  if (!block.progression) return block
  const sets = generateSets(block.progression, exercise?.maxWeightKg ?? null, exercise?.loadIncrementKg ?? 2.5, block.sets)
  return sameJson(sets, block.sets) ? block : { ...block, sets }
}

/** Set a new progression config and recompute the sets. */
export function setProgression(block: Block, config: ProgressionConfig, exercise: ExerciseLite | undefined): Block {
  return regenerate({ ...block, progression: normalizeConfig(config) }, exercise)
}

/** Turn computed sets on (default flat scheme) or off (keep the current sets as manual sets). */
export function toggleProgression(block: Block, on: boolean, exercise: ExerciseLite | undefined): Block {
  if (!on) return { ...block, progression: null, sets: block.sets.map(({ overridden: _o, pctOfMax: _p, ...s }) => s) }
  if (block.progression) return block
  const progression = defaultConfig('flat')
  return { ...block, progression, sets: generateSets(progression, exercise?.maxWeightKg ?? null, exercise?.loadIncrementKg ?? 2.5) }
}

/**
 * Switch scheme: take the new scheme's default %/reps, keep the set counts.
 * Switching to custom starts from the rows the current scheme computes.
 */
export function changeScheme(config: ProgressionConfig, scheme: ProgressionScheme): ProgressionConfig {
  if (scheme === config.scheme) return config
  if (scheme === 'custom') {
    const custom = workingTargets(config).map((t) => ({ pct: Math.round(t.pct * 10) / 10, reps: t.reps }))
    return { ...config, scheme, custom: custom.length > 0 ? custom : defaultConfig('custom').custom, workSets: Math.max(1, custom.length) }
  }
  const d = defaultConfig(scheme)
  return { ...d, workSets: config.workSets, warmupSets: config.warmupSets }
}

/** Keep `workSets` = number of custom rows for custom schemes; clamp counts. */
export function normalizeConfig(config: ProgressionConfig): ProgressionConfig {
  const warmupSets = clampInt(config.warmupSets, 0, 10)
  if (config.scheme === 'custom') {
    const custom = config.custom ?? []
    return { ...config, warmupSets, workSets: custom.length }
  }
  const { custom: _c, ...rest } = config
  return { ...rest, warmupSets, workSets: clampInt(config.workSets, 1, 20) }
}

/** Custom scheme: resize the rows list (new rows copy the last one). */
export function resizeCustom(config: ProgressionConfig, count: number): ProgressionConfig {
  const rows = [...(config.custom ?? [])]
  const n = clampInt(count, 1, 20)
  while (rows.length < n) rows.push({ ...(rows[rows.length - 1] ?? { pct: 75, reps: 8 }) })
  return { ...config, custom: rows.slice(0, n), workSets: n }
}

/** Override a computed value: the set is kept as is by later regenerations. */
export function overrideSet(block: Block, setId: string, changes: Pick<PlannedSet, 'weightKg' | 'reps'>): Block {
  return updateSet(block, setId, { ...changes, overridden: true })
}

/** Drop an override and recompute that set. */
export function resetOverride(block: Block, setId: string, exercise: ExerciseLite | undefined): Block {
  const cleared = { ...block, sets: block.sets.map((s) => (s.id === setId ? { ...s, overridden: false } : s)) }
  const next = regenerate(cleared, exercise)
  return next === cleared ? block : next
}

/**
 * Bring progression blocks in line with the exercises' current max/increment
 * (e.g. after the max was edited). Returns the same array when nothing changed.
 */
export function refreshProgressions(items: WorkoutItem[], exercises: ExerciseMap): WorkoutItem[] {
  let changed = false
  const fix = (b: Block) => {
    if (!b.progression) return b
    const ex = exercises[b.exerciseId]
    if (!ex || ex.mode !== 'weighted') return b
    const next = regenerate(b, ex)
    if (next !== b) changed = true
    return next
  }
  const next = items.map((item) => {
    if (item.kind === 'block') return fix(item)
    const blocks = item.blocks.map(fix)
    return blocks.every((b, i) => b === item.blocks[i]) ? item : { ...item, blocks }
  })
  return changed ? next : items
}

// ---------------------------------------------------------------- summaries

/** One-line description of a block's sets, e.g. "4 × 4:00 · 85–95 % HRmax", "Progressive · 4 × 70–85 kg". */
export function blockSummary(block: Block, mode: TrackingMode | undefined): string {
  const sets = block.sets
  if (sets.length === 0) return 'No sets'
  const work = sets.filter((s) => s.type === 'work')
  const warm = sets.filter((s) => s.type === 'warmup').length
  const cool = sets.filter((s) => s.type === 'cooldown').length
  const extra = (warm > 0 ? ` +${warm} warm-up` : '') + (cool > 0 ? ` +${cool} cool-down` : '')
  if (block.progression && mode === 'weighted') {
    const scheme = block.progression.scheme[0].toUpperCase() + block.progression.scheme.slice(1)
    const weights = work.map((s) => s.weightKg).filter((w): w is number => w !== undefined)
    const range = weights.length > 0 ? ` · ${rangeText(weights, formatWeight)}` : ''
    return `${scheme} · ${work.length} sets${range}${extra}`
  }
  const values = sets.map((s) => setValueText(s, mode))
  const allSame = values.every((v) => v === values[0])
  const label = allSame ? `${sets.length} × ${values[0]}` : sets.length <= 5 ? values.join(', ') : `${sets.length} sets`
  const intensity = sets.find((s) => s.type === 'work')?.intensity ?? sets[0].intensity
  return intensity ? `${label} · ${intensity}` : label
}

/** Short text of one set's planned target. */
export function setValueText(set: PlannedSet, mode: TrackingMode | undefined): string {
  switch (mode) {
    case 'weighted':
      return [set.reps !== undefined ? `${set.reps}` : null, set.weightKg !== undefined ? formatWeight(set.weightKg) : null].filter(Boolean).join(' × ') || '–'
    case 'reps':
      return set.reps !== undefined ? `${set.reps} reps` : '–'
    case 'distance':
      return set.distanceM !== undefined ? formatDistance(set.distanceM) : '–'
    case 'duration':
    case 'hold':
      return set.durationSec !== undefined ? formatDuration(set.durationSec) : '–'
    case 'climb':
      return [set.grade || null, set.attempts !== undefined ? `${set.attempts} att.` : null].filter(Boolean).join(' · ') || '–'
    default:
      return '–'
  }
}

/** "4 blocks · Elliptical, Airbike" style summary of a workout. */
export function workoutSummary(items: WorkoutItem[], exercises: ExerciseMap): string {
  if (items.length === 0) return 'Empty'
  const blocks = items.flatMap((item) => (item.kind === 'group' ? item.blocks : [item]))
  const groups = items.filter((i) => i.kind === 'group').length
  const names: string[] = []
  for (const b of blocks) {
    const name = exercises[b.exerciseId]?.name ?? 'Unknown exercise'
    if (!names.includes(name)) names.push(name)
  }
  const shown = names.length > 4 ? `${names.slice(0, 4).join(', ')} +${names.length - 4}` : names.join(', ')
  const counts = `${blocks.length} block${blocks.length === 1 ? '' : 's'}${groups > 0 ? `, ${groups} group${groups === 1 ? '' : 's'}` : ''}`
  return `${counts} · ${shown}`
}

// ---------------------------------------------------------------- helpers

function rangeText(values: number[], fmt: (n: number) => string): string {
  const min = Math.min(...values)
  const max = Math.max(...values)
  return min === max ? fmt(min) : `${trim(min)}–${fmt(max)}`
}

const trim = (n: number) => String(Number(n.toFixed(2)))

function insertAt<T>(list: T[], index: number, value: T): T[] {
  return [...list.slice(0, index), value, ...list.slice(index)]
}

export function arrayMove<T>(list: T[], from: number, to: number): T[] {
  const next = [...list]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
}

function clampInt(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(Number.isFinite(n) ? n : min)))
}

function stripMeta({ id: _id, overridden: _o, ...rest }: PlannedSet): Omit<PlannedSet, 'id'> {
  return rest
}

function stripUndefined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}
