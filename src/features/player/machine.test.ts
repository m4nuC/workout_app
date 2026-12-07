import { describe, expect, it } from 'vitest'
import { buildTimeline, newBlock, newGroup, newPlannedSet, type PlayerState, type Step } from '@/domain'
import { catchUp, reduce, startPlayer, stepElapsedMs, stepRemainingSec, targetKey, totalElapsedMs, type PlayerEffect, type PlayerEvent, type Result } from './machine'

const T0 = Date.UTC(2026, 11, 7, 9, 0, 0)
const sec = (n: number) => n * 1000
const ex = {
  bike: { name: 'Airbike', mode: 'duration' as const },
  squat: { name: 'Squat', mode: 'weighted' as const },
  plank: { name: 'Plank', mode: 'hold' as const },
}

/** 3 × 20 s intervals, 10 s auto active rest, then 1 × 30 s cool-down after a 15 s rest. */
function intervalTimeline(): Step[] {
  return buildTimeline(
    [
      newBlock('bike', {
        id: 'intervals',
        sets: [1, 2, 3].map(() => newPlannedSet('work', { durationSec: 20, intensity: 'hard' })),
        restBetweenSetsSec: 10,
        restAfterSec: 15,
        activeRest: true,
        restIntensity: 'easy',
      }),
      newBlock('bike', { id: 'cooldown', sets: [newPlannedSet('cooldown', { durationSec: 30 })], restAfterSec: 0 }),
    ],
    ex,
  )
}

/** Squat 3 × 5 @ 100 kg, 90 s rest (not auto), then 2 × plank 30 s. */
function strengthTimeline(): Step[] {
  return buildTimeline(
    [
      newBlock('squat', { id: 'squat', sets: [1, 2, 3].map(() => newPlannedSet('work', { reps: 5, weightKg: 100 })), restBetweenSetsSec: 90, restAfterSec: 60 }),
      newBlock('plank', { id: 'plank', sets: [1, 2].map(() => newPlannedSet('work', { durationSec: 30 })), restBetweenSetsSec: 20, restAfterSec: 0 }),
    ],
    ex,
  )
}

/** Apply events in sequence; collects all effects. */
function run(state: PlayerState, timeline: Step[], events: [PlayerEvent, number][]): Result {
  let s = state
  const effects: PlayerEffect[] = []
  for (const [e, at] of events) {
    const r = reduce(s, e, timeline, at)
    s = r.state
    effects.push(...r.effects)
  }
  return { state: s, effects }
}

const logs = (effects: PlayerEffect[]) => effects.filter((e) => e.type === 'logWork')
const rests = (effects: PlayerEffect[]) => effects.filter((e) => e.type === 'logRest')

describe('timeline used by the tests', () => {
  it('interval timeline is all auto', () => {
    const tl = intervalTimeline()
    expect(tl.map((s) => `${s.kind}:${s.durationSec}:${s.auto}`)).toEqual([
      'work:20:true',
      'rest:10:true',
      'work:20:true',
      'rest:10:true',
      'work:20:true',
      'rest:15:true',
      'work:30:true',
    ])
  })
})

describe('auto-advance', () => {
  it('a countdown step ends by itself at its deadline and the next one starts there', () => {
    const tl = intervalTimeline()
    const s0 = startPlayer(T0)
    expect(stepRemainingSec(s0, tl[0], T0 + sec(5))).toBe(15)

    const before = reduce(s0, { type: 'tick' }, tl, T0 + sec(19.9))
    expect(before.state).toBe(s0) // nothing happened: same object
    expect(before.effects).toEqual([])

    const r = reduce(s0, { type: 'tick' }, tl, T0 + sec(21))
    expect(r.state.stepIndex).toBe(1)
    expect(r.state.stepStartedAtMs).toBe(T0 + sec(20))
    expect(logs(r.effects)).toEqual([
      expect.objectContaining({ stepIndex: 0, startedAtMs: T0, endedAtMs: T0 + sec(20), workSec: 20, skipped: false, actual: { durationSec: 20, intensity: 'hard' } }),
    ])
    expect(r.effects).toContainEqual({ type: 'cue', cue: 'rest', atMs: T0 + sec(20) })
    expect(stepRemainingSec(r.state, tl[1], T0 + sec(21))).toBe(9)
  })

  it('runs a whole interval workout untouched and finishes with one log per set and rests filled', () => {
    const tl = intervalTimeline()
    let s = startPlayer(T0)
    const effects: PlayerEffect[] = []
    // Tick every 250 ms for 3 minutes.
    for (let t = T0; t <= T0 + sec(180); t += 250) {
      const r = reduce(s, { type: 'tick' }, tl, t)
      s = r.state
      effects.push(...r.effects)
    }
    const total = 20 + 10 + 20 + 10 + 20 + 15 + 30
    expect(s.stepIndex).toBe(tl.length)
    expect(s.finishedAtMs).toBe(T0 + sec(total))
    expect(logs(effects).map((l) => [l.stepIndex, l.workSec, l.skipped])).toEqual([
      [0, 20, false],
      [2, 20, false],
      [4, 20, false],
      [6, 30, false],
    ])
    expect(rests(effects).map((l) => [l.workStepIndex, l.restSec])).toEqual([
      [0, 10],
      [2, 10],
      [4, 15],
    ])
    expect(effects.filter((e) => e.type === 'finished')).toEqual([{ type: 'finished', atMs: T0 + sec(total) }])
    expect(totalElapsedMs(s, T0 + sec(500))).toBe(sec(total))
  })
})

describe('non-auto steps', () => {
  it('stopwatch work waits for Done; rest overruns in negative and logs the real rest', () => {
    const tl = strengthTimeline()
    let s = startPlayer(T0)
    // Nothing happens however long we wait on a rep set.
    expect(reduce(s, { type: 'tick' }, tl, T0 + sec(600)).state).toBe(s)
    expect(stepRemainingSec(s, tl[0], T0 + sec(42))).toBeNull()
    expect(stepElapsedMs(s, T0 + sec(42))).toBe(sec(42))

    let r = reduce(s, { type: 'done' }, tl, T0 + sec(40))
    s = r.state
    expect(s.stepIndex).toBe(1)
    expect(logs(r.effects)[0]).toMatchObject({ stepIndex: 0, workSec: 40, actual: { reps: 5, weightKg: 100 } })

    // Rest of 90 s (not auto: next set is a rep set) keeps counting past zero.
    r = reduce(s, { type: 'tick' }, tl, T0 + sec(40 + 120))
    expect(r.state.stepIndex).toBe(1)
    expect(stepRemainingSec(r.state, tl[1], T0 + sec(160))).toBe(-30)

    r = reduce(s, { type: 'skip' }, tl, T0 + sec(160))
    expect(r.state.stepIndex).toBe(2)
    expect(rests(r.effects)).toEqual([expect.objectContaining({ workStepIndex: 0, restSec: 120 })])
    expect(logs(r.effects)).toEqual([])
  })
})

describe('pause / resume', () => {
  it('freezes the countdown and shifts the deadline by the paused time', () => {
    const tl = intervalTimeline()
    const r = run(startPlayer(T0), tl, [
      [{ type: 'pause' }, T0 + sec(5)],
      [{ type: 'tick' }, T0 + sec(100)], // long pause: nothing advances
    ])
    expect(r.state.stepIndex).toBe(0)
    expect(stepRemainingSec(r.state, tl[0], T0 + sec(100))).toBe(15)
    expect(totalElapsedMs(r.state, T0 + sec(100))).toBe(sec(5))

    const resumed = reduce(r.state, { type: 'resume' }, tl, T0 + sec(100))
    expect(resumed.state.pausedAtMs).toBeNull()
    expect(resumed.state.pausedTotalMs).toBe(sec(95))
    expect(stepRemainingSec(resumed.state, tl[0], T0 + sec(110))).toBe(5)

    const after = reduce(resumed.state, { type: 'tick' }, tl, T0 + sec(116))
    expect(after.state.stepIndex).toBe(1)
    expect(after.state.stepStartedAtMs).toBe(T0 + sec(115))
    expect(logs(after.effects)[0]).toMatchObject({ workSec: 20, startedAtMs: T0, endedAtMs: T0 + sec(115) })
    expect(totalElapsedMs(after.state, T0 + sec(116))).toBe(sec(21))
  })

  it('resume is a no-op when not paused; pause twice keeps the first pause time', () => {
    const tl = intervalTimeline()
    const s = startPlayer(T0)
    const r = run(s, tl, [
      [{ type: 'pause' }, T0 + sec(2)],
      [{ type: 'pause' }, T0 + sec(4)],
    ])
    expect(r.state.pausedAtMs).toBe(T0 + sec(2))
    expect(reduce(s, { type: 'resume' }, tl, T0 + sec(1)).state).toBe(s)
  })

  it('Done while paused excludes the paused time from the set', () => {
    const tl = strengthTimeline()
    const r = run(startPlayer(T0), tl, [
      [{ type: 'pause' }, T0 + sec(10)],
      [{ type: 'done' }, T0 + sec(70)],
    ])
    expect(logs(r.effects)[0]).toMatchObject({ workSec: 10 })
    expect(r.state.pausedAtMs).toBeNull()
    expect(r.state.pausedTotalMs).toBe(sec(60))
  })
})

describe('rest ±15 s', () => {
  it('extends and shortens a non-auto rest; the logged rest is the time actually taken', () => {
    const tl = strengthTimeline()
    let r = reduce(startPlayer(T0), { type: 'done' }, tl, T0 + sec(30))
    r = run(r.state, tl, [
      [{ type: 'adjustRest', deltaSec: 15 }, T0 + sec(40)],
      [{ type: 'adjustRest', deltaSec: 15 }, T0 + sec(41)],
    ])
    expect(r.state.stepAdjustSec).toBe(30)
    expect(stepRemainingSec(r.state, tl[1], T0 + sec(30 + 60))).toBe(60) // 120 planned − 60 elapsed
    r = reduce(r.state, { type: 'adjustRest', deltaSec: -15 }, tl, T0 + sec(90))
    expect(stepRemainingSec(r.state, tl[1], T0 + sec(90))).toBe(45)
    // Cannot go below zero total.
    const neg = reduce(r.state, { type: 'adjustRest', deltaSec: -1000 }, tl, T0 + sec(90))
    expect(neg.state.stepAdjustSec).toBe(-90)
  })

  it('an auto rest shortened past the elapsed time ends now, not in the past', () => {
    const tl = intervalTimeline()
    let r = reduce(startPlayer(T0), { type: 'tick' }, tl, T0 + sec(25)) // in the 10 s rest, 5 s elapsed
    expect(r.state.stepIndex).toBe(1)
    r = reduce(r.state, { type: 'adjustRest', deltaSec: -15 }, tl, T0 + sec(25))
    expect(r.state.stepIndex).toBe(2)
    expect(r.state.stepStartedAtMs).toBe(T0 + sec(25))
    expect(rests(r.effects)).toEqual([expect.objectContaining({ restSec: 5 })])
  })

  it('+15 s delays an auto rest', () => {
    const tl = intervalTimeline()
    let r = reduce(startPlayer(T0), { type: 'tick' }, tl, T0 + sec(21))
    r = reduce(r.state, { type: 'adjustRest', deltaSec: 15 }, tl, T0 + sec(22))
    expect(reduce(r.state, { type: 'tick' }, tl, T0 + sec(44)).state.stepIndex).toBe(1)
    const after = reduce(r.state, { type: 'tick' }, tl, T0 + sec(45))
    expect(after.state.stepIndex).toBe(2)
    expect(rests(after.effects)[0]).toMatchObject({ restSec: 25 })
  })

  it('is ignored on work steps', () => {
    const tl = strengthTimeline()
    const s = startPlayer(T0)
    expect(reduce(s, { type: 'adjustRest', deltaSec: 15 }, tl, T0).state.stepAdjustSec).toBe(0)
  })
})

describe('skip / previous / skip block', () => {
  it('skip on a work step logs it skipped and moves on to the following rest', () => {
    const tl = strengthTimeline()
    const r = reduce(startPlayer(T0), { type: 'skip' }, tl, T0 + sec(3))
    expect(r.state.stepIndex).toBe(1)
    expect(logs(r.effects)).toEqual([expect.objectContaining({ stepIndex: 0, skipped: true, actual: {} })])
  })

  it('previous from a rest goes back to redo the set just done; from a work step to the previous set', () => {
    const tl = strengthTimeline()
    let r = reduce(startPlayer(T0), { type: 'done' }, tl, T0 + sec(30))
    r = reduce(r.state, { type: 'previous' }, tl, T0 + sec(35))
    expect(r.state.stepIndex).toBe(0)
    expect(r.state.stepStartedAtMs).toBe(T0 + sec(35))
    // Redo it, rest, go to set 2, then previous → set 1 again (skipping the rest).
    r = run(r.state, tl, [
      [{ type: 'done' }, T0 + sec(60)],
      [{ type: 'skip' }, T0 + sec(70)],
    ])
    expect(r.state.stepIndex).toBe(2)
    r = reduce(r.state, { type: 'previous' }, tl, T0 + sec(75))
    expect(r.state.stepIndex).toBe(0)
    // On the very first step it restarts the step.
    r = reduce(r.state, { type: 'previous' }, tl, T0 + sec(80))
    expect(r.state.stepIndex).toBe(0)
    expect(r.state.stepStartedAtMs).toBe(T0 + sec(80))
  })

  it('skip block logs the remaining sets as skipped and jumps to the next block (skipping the rest after it)', () => {
    const tl = strengthTimeline() // 0 W,1 R,2 W,3 R,4 W,5 R(after),6 plank W,7 R,8 plank W
    let r = reduce(startPlayer(T0), { type: 'done' }, tl, T0 + sec(30)) // now in rest 1
    r = reduce(r.state, { type: 'skipBlock' }, tl, T0 + sec(40))
    expect(r.state.stepIndex).toBe(6)
    expect(tl[6].blockId).toBe('plank')
    expect(rests(r.effects)).toEqual([expect.objectContaining({ workStepIndex: 0, restSec: 10 })])
    expect(logs(r.effects).map((l) => [l.stepIndex, l.skipped])).toEqual([
      [2, true],
      [4, true],
    ])
  })

  it('skip block on the last block finishes the workout', () => {
    const tl = strengthTimeline()
    const s: PlayerState = { ...startPlayer(T0), stepIndex: 6 }
    const r = reduce(s, { type: 'skipBlock' }, tl, T0 + sec(5))
    expect(r.state.stepIndex).toBe(tl.length)
    expect(r.state.finishedAtMs).toBe(T0 + sec(5))
    expect(logs(r.effects).map((l) => [l.stepIndex, l.skipped, l.workSec])).toEqual([
      [6, true, 5],
      [8, true, 0],
    ])
    expect(r.effects).toContainEqual({ type: 'finished', atMs: T0 + sec(5) })
  })

  it('skip block in a group skips only the current block of the current round', () => {
    const tl = buildTimeline(
      [
        newGroup({
          id: 'g',
          rounds: 2,
          restBetweenRoundsSec: 60,
          blocks: [
            newBlock('squat', { id: 'a', sets: [newPlannedSet('work', { reps: 5 }), newPlannedSet('work', { reps: 5 })], restBetweenSetsSec: 30, restAfterSec: 10 }),
            newBlock('plank', { id: 'b', sets: [newPlannedSet('work', { durationSec: 20 })], restAfterSec: 0 }),
          ],
        }),
      ],
      ex,
    )
    const r = reduce(startPlayer(T0), { type: 'skipBlock' }, tl, T0 + sec(1))
    const step = tl[r.state.stepIndex]
    expect([step.blockId, step.round, step.kind]).toEqual(['b', 1, 'work'])
  })
})

describe('reload catch-up', () => {
  it('a persisted state resumed long after completes every elapsed auto step with exact timestamps', () => {
    const tl = intervalTimeline()
    // Persist after 5 s, "reload" 75 s later.
    const persisted = JSON.parse(JSON.stringify(reduce(startPlayer(T0), { type: 'tick' }, tl, T0 + sec(5)).state)) as PlayerState
    const r = catchUp(persisted, tl, T0 + sec(80))
    // 0–20 W, 20–30 R, 30–50 W, 50–60 R, 60–80 W → at 80 s we just entered the 15 s rest.
    expect(r.state.stepIndex).toBe(5)
    expect(r.state.stepStartedAtMs).toBe(T0 + sec(80))
    expect(logs(r.effects).map((l) => [l.stepIndex, l.startedAtMs - T0, l.endedAtMs - T0])).toEqual([
      [0, 0, sec(20)],
      [2, sec(30), sec(50)],
      [4, sec(60), sec(80)],
    ])
    expect(rests(r.effects).map((l) => [l.workStepIndex, l.restSec])).toEqual([
      [0, 10],
      [2, 10],
    ])
    expect(stepRemainingSec(r.state, tl[5], T0 + sec(84))).toBe(11)
  })

  it('catch-up stops at the first stopwatch step', () => {
    const tl = buildTimeline(
      [
        newBlock('plank', { sets: [newPlannedSet('work', { durationSec: 30 })], restAfterSec: 10 }),
        newBlock('squat', { sets: [newPlannedSet('work', { reps: 5, weightKg: 60 })], restAfterSec: 0 }),
      ],
      ex,
    )
    // plank 30 s auto → rest 10 s (not auto: next is a rep set) → squat.
    const r = catchUp(startPlayer(T0), tl, T0 + sec(3600))
    expect(r.state.stepIndex).toBe(1)
    expect(stepRemainingSec(r.state, tl[1], T0 + sec(3600))).toBe(10 - 3570)
    expect(logs(r.effects)[0].actual).toEqual({ durationSec: 30, completed: true })
  })

  it('a paused persisted state stays paused on reload', () => {
    const tl = intervalTimeline()
    const s = reduce(startPlayer(T0), { type: 'pause' }, tl, T0 + sec(5)).state
    expect(catchUp(s, tl, T0 + sec(9999)).state).toBe(s)
  })
})

describe('end of workout', () => {
  it('End during a timed step logs the partial work and finishes', () => {
    const tl = intervalTimeline()
    const r = reduce(startPlayer(T0), { type: 'end' }, tl, T0 + sec(12))
    expect(r.state.stepIndex).toBe(tl.length)
    expect(r.state.finishedAtMs).toBe(T0 + sec(12))
    expect(logs(r.effects)).toEqual([expect.objectContaining({ stepIndex: 0, workSec: 12, skipped: false, actual: { durationSec: 12, intensity: 'hard' } })])
    // Nothing else happens afterwards.
    expect(reduce(r.state, { type: 'tick' }, tl, T0 + sec(999)).effects).toEqual([])
    expect(totalElapsedMs(r.state, T0 + sec(999))).toBe(sec(12))
  })

  it('End during a stopwatch set does not log an unfinished set; during a rest it records the rest', () => {
    const tl = strengthTimeline()
    expect(logs(reduce(startPlayer(T0), { type: 'end' }, tl, T0 + sec(20)).effects)).toEqual([])
    const inRest = reduce(startPlayer(T0), { type: 'done' }, tl, T0 + sec(20)).state
    const r = reduce(inRest, { type: 'end' }, tl, T0 + sec(50))
    expect(rests(r.effects)).toEqual([expect.objectContaining({ workStepIndex: 0, restSec: 30 })])
  })

  it('Done on the last step finishes with an end cue', () => {
    const tl = strengthTimeline()
    const s: PlayerState = { ...startPlayer(T0), stepIndex: tl.length - 1 }
    const r = reduce(s, { type: 'done' }, tl, T0 + sec(30))
    expect(r.state.finishedAtMs).toBe(T0 + sec(30))
    expect(r.effects).toContainEqual({ type: 'cue', cue: 'end', atMs: T0 + sec(30) })
    expect(r.effects).toContainEqual({ type: 'finished', atMs: T0 + sec(30) })
  })
})

describe('live targets and ad-hoc blocks', () => {
  it('a live weight/reps adjustment ends up in the logged actual values (planned unchanged)', () => {
    const tl = strengthTimeline()
    let r = reduce(startPlayer(T0), { type: 'setTarget', key: targetKey(tl[0]), values: { weightKg: 102.5 } }, tl, T0 + sec(1))
    r = reduce(r.state, { type: 'setTarget', key: targetKey(tl[0]), values: { reps: 4 } }, tl, T0 + sec(2))
    r = reduce(r.state, { type: 'done' }, tl, T0 + sec(30))
    expect(logs(r.effects)[0]).toMatchObject({ planned: { reps: 5, weightKg: 100 }, actual: { reps: 4, weightKg: 102.5 } })
  })

  it('appending a block after the end jumps to its first set (skipping the inserted rest)', () => {
    const items = [newBlock('squat', { id: 'a', sets: [newPlannedSet('work', { reps: 5 })], restAfterSec: 120 })]
    let tl = buildTimeline(items, ex)
    let r = reduce(startPlayer(T0), { type: 'done' }, tl, T0 + sec(30))
    expect(r.state.finishedAtMs).toBe(T0 + sec(30))
    tl = buildTimeline([...items, newBlock('plank', { id: 'b', sets: [newPlannedSet('work', { durationSec: 30 })] })], ex)
    expect(tl.map((s) => s.kind)).toEqual(['work', 'rest', 'work'])
    r = reduce(r.state, { type: 'blockAppended', blockId: 'b' }, tl, T0 + sec(100))
    expect(r.state.stepIndex).toBe(2)
    expect(r.state.finishedAtMs).toBeNull()
    expect(r.state.stepStartedAtMs).toBe(T0 + sec(100))
    expect(totalElapsedMs(r.state, T0 + sec(110))).toBe(sec(110))
  })

  it('appending a block while still running changes nothing', () => {
    const items = [newBlock('squat', { id: 'a', sets: [newPlannedSet('work', { reps: 5 })] })]
    const s = startPlayer(T0)
    const tl = buildTimeline([...items, newBlock('plank', { id: 'b', sets: [newPlannedSet('work', { durationSec: 30 })] })], ex)
    expect(reduce(s, { type: 'blockAppended', blockId: 'b' }, tl, T0 + sec(5)).state).toBe(s)
  })

  it('an empty timeline is finished immediately', () => {
    const r = reduce(startPlayer(T0), { type: 'done' }, [], T0)
    expect(r.state.stepIndex).toBe(0)
    expect(r.effects).toEqual([])
  })
})
