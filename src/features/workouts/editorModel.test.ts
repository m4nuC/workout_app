import { describe, expect, it } from 'vitest'
import { defaultConfig, estimateDurationSec, newBlock, newGroup, newPlannedSet, seedExercises, seedFirstWorkout, type Block, type Group, type WorkoutItem } from '@/domain'
import {
  addSet,
  applyIntervalPreset,
  blockSummary,
  canGroupWithNext,
  canMove,
  changeScheme,
  duplicateItem,
  duplicateSet,
  findItem,
  groupWithNext,
  moveItem,
  newBlockFor,
  overrideSet,
  refreshProgressions,
  removeFromGroup,
  removeItem,
  removeSet,
  reorder,
  resetOverride,
  resizeCustom,
  setProgression,
  toggleProgression,
  ungroup,
  updateBlock,
  updateSet,
  workoutSummary,
  type ExerciseLite,
} from './editorModel'

const squat: ExerciseLite = { id: 'squat', name: 'Back Squat', mode: 'weighted', maxWeightKg: 100, loadIncrementKg: 2.5 }
const bike: ExerciseLite = { id: 'bike', name: 'Airbike', mode: 'duration', maxWeightKg: null, loadIncrementKg: 2.5 }
const plank: ExerciseLite = { id: 'plank', name: 'Plank', mode: 'hold', maxWeightKg: null, loadIncrementKg: 2.5 }

const ids = (items: WorkoutItem[]) => items.map((i) => (i.kind === 'group' ? `G[${i.blocks.map((b) => b.id).join(',')}]` : i.id))
const blk = (id: string) => newBlock('bike', { id, sets: [newPlannedSet('work', { durationSec: 60 })] })
const work = (b: Block) => b.sets.filter((s) => s.type === 'work')

describe('new blocks', () => {
  it('weighted blocks start with a computed flat progression', () => {
    const b = newBlockFor(squat)
    expect(b.progression?.scheme).toBe('flat')
    expect(b.sets.map((s) => s.weightKg)).toEqual([80, 80, 80, 80])
  })
  it('other modes get sensible default sets', () => {
    expect(newBlockFor(bike).sets).toEqual([expect.objectContaining({ durationSec: 600, type: 'work' })])
    expect(newBlockFor(plank).sets).toHaveLength(3)
    expect(newBlockFor(bike).progression).toBeNull()
  })
})

describe('item operations', () => {
  const base = (): WorkoutItem[] => [blk('a'), blk('b'), newGroup({ id: 'g', blocks: [blk('c'), blk('d')] }), blk('e')]

  it('updates a block at top level or inside a group, same ref when absent', () => {
    const items = base()
    const next = updateBlock(items, 'd', (b) => ({ ...b, note: 'x' }))
    expect((findItem(next, 'd') as Block).note).toBe('x')
    expect(updateBlock(items, 'zzz', (b) => b)).toBe(items)
  })

  it('removes blocks and groups; empty groups vanish', () => {
    expect(ids(removeItem(base(), 'b'))).toEqual(['a', 'G[c,d]', 'e'])
    expect(ids(removeItem(base(), 'c'))).toEqual(['a', 'b', 'G[d]', 'e'])
    expect(ids(removeItem(base(), 'g'))).toEqual(['a', 'b', 'e'])
    expect(ids(removeItem(removeItem(base(), 'c'), 'd'))).toEqual(['a', 'b', 'e'])
  })

  it('duplicates with fresh ids right after the original', () => {
    const { items, newId } = duplicateItem(base(), 'c')
    const g = items[2] as Group
    expect(g.blocks).toHaveLength(3)
    expect(g.blocks[1].id).toBe(newId)
    expect(g.blocks[1].sets[0].id).not.toBe(g.blocks[0].sets[0].id)
    const dupGroup = duplicateItem(base(), 'g')
    expect(dupGroup.items).toHaveLength(5)
    expect(dupGroup.items[3].id).toBe(dupGroup.newId)
    expect((dupGroup.items[3] as Group).blocks.map((b) => b.id)).not.toContain('c')
  })

  it('moves up/down within the container only', () => {
    expect(ids(moveItem(base(), 'b', -1))).toEqual(['b', 'a', 'G[c,d]', 'e'])
    expect(ids(moveItem(base(), 'g', 1))).toEqual(['a', 'b', 'e', 'G[c,d]'])
    expect(ids(moveItem(base(), 'd', -1))).toEqual(['a', 'b', 'G[d,c]', 'e'])
    expect(canMove(base(), 'a', -1)).toBe(false)
    expect(canMove(base(), 'd', 1)).toBe(false)
    expect(canMove(base(), 'e', -1)).toBe(true)
  })

  it('reorders by drag within the same container', () => {
    expect(ids(reorder(base(), 'a', 'e'))).toEqual(['b', 'G[c,d]', 'e', 'a'])
    expect(ids(reorder(base(), 'd', 'c'))).toEqual(['a', 'b', 'G[d,c]', 'e'])
    const items = base()
    expect(reorder(items, 'a', 'c')).toBe(items) // across containers: no-op
  })

  it('groups with the next item in every combination', () => {
    const r1 = groupWithNext(base(), 'a')
    expect(ids(r1.items)).toEqual(['G[a,b]', 'G[c,d]', 'e'])
    expect((r1.items[0] as Group).rounds).toBe(3)
    expect(r1.groupId).toBe(r1.items[0].id)
    expect(ids(groupWithNext(base(), 'b').items)).toEqual(['a', 'G[b,c,d]', 'e'])
    expect(groupWithNext(base(), 'b').groupId).toBe('g')
    expect(ids(groupWithNext(base(), 'g').items)).toEqual(['a', 'b', 'G[c,d,e]'])
    expect(canGroupWithNext(base(), 'e')).toBe(false)
    expect(canGroupWithNext(base(), 'c')).toBe(false) // nested blocks are not top-level
  })

  it('ungroups and removes a block from its group', () => {
    expect(ids(ungroup(base(), 'g'))).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(ids(removeFromGroup(base(), 'c'))).toEqual(['a', 'b', 'G[d]', 'c', 'e'])
    const single: WorkoutItem[] = [newGroup({ id: 'g', blocks: [blk('x')] })]
    expect(ids(removeFromGroup(single, 'x'))).toEqual(['x'])
  })
})

describe('sets', () => {
  it('adds (copying the last set), duplicates, updates and removes sets', () => {
    let b = newBlock('bike', { sets: [newPlannedSet('work', { durationSec: 240, intensity: 'hard' })] })
    b = addSet(b, 'duration')
    expect(b.sets).toHaveLength(2)
    expect(b.sets[1]).toMatchObject({ durationSec: 240, intensity: 'hard', type: 'work' })
    expect(b.sets[1].id).not.toBe(b.sets[0].id)
    b = duplicateSet(b, b.sets[0].id)
    expect(b.sets).toHaveLength(3)
    b = updateSet(b, b.sets[0].id, { intensity: undefined, type: 'warmup' })
    expect(b.sets[0]).not.toHaveProperty('intensity')
    expect(b.sets[0].type).toBe('warmup')
    b = removeSet(b, b.sets[0].id)
    expect(b.sets).toHaveLength(2)
    expect(addSet(newBlock('x'), 'reps').sets).toEqual([expect.objectContaining({ reps: 10 })])
  })

  it('applies the Norwegian 4×4 preset', () => {
    const b = applyIntervalPreset(newBlockFor(bike), 'norwegian4x4')
    expect(b.sets.map((s) => s.durationSec)).toEqual([240, 240, 240, 240])
    expect(b).toMatchObject({ restBetweenSetsSec: 180, activeRest: true, exerciseId: 'bike' })
    expect(blockSummary(b, 'duration')).toBe('4 × 4:00 · 85–95 % HRmax')
    const mixed = updateSet(b, b.sets[0].id, { durationSec: 300 })
    expect(blockSummary(mixed, 'duration')).toBe('5:00, 4:00, 4:00, 4:00 · 85–95 % HRmax')
    expect(blockSummary(applyIntervalPreset(b, 'tabata'), 'duration')).toBe('8 × 0:20 · All-out')
  })
})

describe('progression', () => {
  const progressive = (warmupSets = 0) => ({ ...defaultConfig('progressive'), warmupSets })

  it('computes progressive 70/75/80/85 from a 100 kg max', () => {
    const b = setProgression(newBlockFor(squat), progressive(), squat)
    expect(work(b).map((s) => [s.weightKg, s.reps])).toEqual([
      [70, 10],
      [75, 8],
      [80, 6],
      [85, 4],
    ])
  })

  it('keeps overrides across regenerations and can reset them', () => {
    let b = setProgression(newBlockFor(squat), progressive(), squat)
    const second = b.sets[1].id
    b = overrideSet(b, second, { weightKg: 77.5 })
    expect(b.sets[1]).toMatchObject({ weightKg: 77.5, overridden: true })
    b = setProgression(b, { ...progressive(), startPct: 60 }, squat)
    expect(b.sets[0].weightKg).toBe(60)
    expect(b.sets[1]).toMatchObject({ id: second, weightKg: 77.5, overridden: true })
    b = resetOverride(b, second, squat)
    expect(b.sets[1].id).toBe(second)
    expect(b.sets[1].overridden).toBeUndefined()
    expect(b.sets[1].weightKg).toBe(67.5) // 60→85 ladder: 60, 68.33 → 67.5
  })

  it('adds warm-ups and refreshes when the max changes', () => {
    const b = setProgression(newBlockFor(squat), progressive(2), squat)
    expect(b.sets.filter((s) => s.type === 'warmup').map((s) => s.weightKg)).toEqual([27.5, 55])
    const items: WorkoutItem[] = [b, newGroup({ blocks: [b] })]
    expect(refreshProgressions(items, { squat })).toBe(items)
    const heavier = refreshProgressions(items, { squat: { ...squat, maxWeightKg: 120 } })
    expect(heavier).not.toBe(items)
    expect(work(heavier[0] as Block)[0].weightKg).toBe(85)
    expect(work((heavier[1] as Group).blocks[0])[0].weightKg).toBe(85)
  })

  it('omits weights when the exercise has no max', () => {
    const b = setProgression(newBlockFor({ ...squat, maxWeightKg: null }), progressive(), { ...squat, maxWeightKg: null })
    expect(b.sets.every((s) => s.weightKg === undefined)).toBe(true)
    expect(b.sets.map((s) => s.reps)).toEqual([10, 8, 6, 4])
  })

  it('switches scheme keeping set counts; custom starts from current rows', () => {
    const c = { ...defaultConfig('progressive'), workSets: 3, warmupSets: 1 }
    expect(changeScheme(c, 'flat')).toMatchObject({ scheme: 'flat', workSets: 3, warmupSets: 1, startPct: 80 })
    const custom = changeScheme(c, 'custom')
    expect(custom.custom).toEqual([
      { pct: 70, reps: 10 },
      { pct: 77.5, reps: 7 },
      { pct: 85, reps: 4 },
    ])
    expect(resizeCustom(custom, 4).custom).toHaveLength(4)
    expect(resizeCustom(custom, 4).workSets).toBe(4)
    const b = setProgression(newBlockFor(squat), resizeCustom(custom, 2), squat)
    expect(work(b).map((s) => s.weightKg)).toEqual([70, 77.5])
  })

  it('turns computed sets off (manual) and back on', () => {
    let b = setProgression(newBlockFor(squat), progressive(), squat)
    b = overrideSet(b, b.sets[0].id, { reps: 12 })
    const manual = toggleProgression(b, false, squat)
    expect(manual.progression).toBeNull()
    expect(manual.sets[0]).toEqual({ id: b.sets[0].id, type: 'work', reps: 12, weightKg: 70 })
    const back = toggleProgression(manual, true, squat)
    expect(back.progression?.scheme).toBe('flat')
  })
})

describe('summaries', () => {
  const exercises = Object.fromEntries(seedExercises.map((e) => [e.id, e]))

  it('summarises the seeded workout and its duration', () => {
    expect(workoutSummary(seedFirstWorkout.items, exercises)).toBe('4 blocks · Elliptical, Airbike')
    expect(estimateDurationSec(seedFirstWorkout.items, exercises)).toBe(6000)
  })

  it('describes progression blocks', () => {
    const b = setProgression(newBlockFor(squat), defaultConfig('progressive'), squat)
    expect(blockSummary(b, 'weighted')).toBe('Progressive · 4 sets · 70–85 kg')
    const withWarmups = setProgression(b, { ...defaultConfig('progressive'), warmupSets: 2 }, squat)
    expect(blockSummary(withWarmups, 'weighted')).toBe('Progressive · 4 sets · 70–85 kg +2 warm-up')
  })
})
