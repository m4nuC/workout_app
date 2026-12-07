// Starter data (SPEC §1, §8). Deterministic ids so two devices seeding
// independently converge; old fixed timestamps so any real edit wins
// last-write-wins during sync.
import type { Block, Exercise, PlannedSet, ScheduleOverride, TrackingMode, Workout } from './types'

export const SEED_TIMESTAMP = '2026-01-01T00:00:00.000Z'

const uuid = (prefix: string, n: number) => `5eed${prefix}-0000-4000-8000-${String(n).padStart(12, '0')}`

export const SEED_IDS = {
  elliptical: uuid('0000', 1),
  airbike: uuid('0000', 2),
  firstWorkout: uuid('0001', 1),
  firstWorkoutOneOff: uuid('0002', 1),
} as const

export const SEED_WORKOUT_NAME = 'Elliptical + Norwegian 4×4'
export const SEED_ONE_OFF_DATE = '2026-12-07'

const rowMeta = (id: string) => ({ id, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP, deletedAt: null, dirty: 1 as const })

type ExerciseSeed = Partial<Omit<Exercise, 'name' | 'mode' | 'category'>> & { name: string; mode: TrackingMode; category: string }

const exerciseSeeds: ExerciseSeed[] = [
  { id: SEED_IDS.elliptical, name: 'Elliptical', category: 'Cardio', mode: 'duration', description: 'Upright posture, push and pull with the arms, steady cadence.', tags: ['machine'] },
  { id: SEED_IDS.airbike, name: 'Airbike', category: 'Cardio', mode: 'duration', description: 'Fan bike. Drive with legs and arms together; resistance rises with effort.', tags: ['machine'] },
  { name: 'Back Squat', category: 'Strength', mode: 'weighted', description: 'Bar on upper back, brace, sit down between the hips, knees track toes.', tags: ['barbell'] },
  { name: 'Bench Press', category: 'Strength', mode: 'weighted', description: 'Shoulder blades pinched, feet planted, bar to lower chest.', tags: ['barbell', 'bench'] },
  { name: 'Deadlift', category: 'Strength', mode: 'weighted', description: 'Bar over mid-foot, flat back, push the floor away.', tags: ['barbell'] },
  { name: 'Overhead Press', category: 'Strength', mode: 'weighted', description: 'Glutes tight, bar in a straight line, head through at the top.', tags: ['barbell'] },
  { name: 'Pull-up', category: 'Strength', mode: 'reps', description: 'Full hang to chin over bar, no kipping.', tags: ['bar'] },
  { name: 'Push-up', category: 'Strength', mode: 'reps', description: 'Body in one line, chest to the floor.', tags: [] },
  { name: 'Rowing Machine', category: 'Cardio', mode: 'distance', description: 'Legs, body, arms — then arms, body, legs.', tags: ['machine'] },
  { name: 'Plank', category: 'Mobility', mode: 'hold', description: 'Forearms under shoulders, squeeze glutes, do not sag.', tags: [] },
  { name: 'Side Plank', category: 'Mobility', mode: 'hold', description: 'Hips high, body in one line.', tags: [], perSide: true },
  { name: 'Downward Dog', category: 'Yoga', mode: 'hold', description: 'Hips up and back, long spine, heels toward the floor.', tags: ['mat'] },
  { name: 'Hip Flexor Stretch', category: 'Mobility', mode: 'hold', description: 'Half-kneeling, tuck the pelvis, lean forward gently.', tags: ['mat'], perSide: true },
  { name: 'Boulder', category: 'Climbing', mode: 'climb', description: 'Bouldering problem.', tags: [] },
  { name: 'Route', category: 'Climbing', mode: 'climb', description: 'Rope route (top rope or lead).', tags: ['rope'] },
]

export const seedExercises: Exercise[] = exerciseSeeds.map((e, i) => ({
  ...rowMeta(e.id ?? uuid('0000', 100 + i)),
  description: '',
  tags: [],
  videoUrl: null,
  maxWeightKg: null,
  loadIncrementKg: 2.5,
  perSide: false,
  ...e,
}))

let setCounter = 0
const seedSet = (values: Omit<PlannedSet, 'id' | 'type'>, type: PlannedSet['type'] = 'work'): PlannedSet => ({
  id: uuid('0004', ++setCounter),
  type,
  ...values,
})

const seedBlock = (n: number, exerciseId: string, values: Partial<Block>): Block => ({
  kind: 'block',
  id: uuid('0003', n),
  exerciseId,
  note: '',
  sets: [],
  restBetweenSetsSec: 0,
  restAfterSec: 0,
  activeRest: false,
  restIntensity: '',
  progression: null,
  ...values,
})

/** SPEC §8: ~1 h 40, every step an auto-advancing countdown. */
export const seedFirstWorkout: Workout = {
  ...rowMeta(SEED_IDS.firstWorkout),
  name: SEED_WORKOUT_NAME,
  note: 'Every step is a countdown that auto-advances with 3-2-1 beeps. Results typed during rests or at the end.',
  items: [
    seedBlock(1, SEED_IDS.elliptical, {
      sets: [seedSet({ durationSec: 60 * 60, intensity: 'Easy, zone 2' })],
    }),
    seedBlock(2, SEED_IDS.airbike, {
      note: 'Warm-up',
      sets: [seedSet({ durationSec: 10 * 60, intensity: 'Easy, building' }, 'warmup')],
    }),
    seedBlock(3, SEED_IDS.airbike, {
      note: 'Norwegian 4×4',
      sets: Array.from({ length: 4 }, () => seedSet({ durationSec: 4 * 60, intensity: '85–95 % HRmax' })),
      restBetweenSetsSec: 3 * 60,
      activeRest: true,
      restIntensity: 'Easy pedalling',
    }),
    seedBlock(4, SEED_IDS.airbike, {
      note: 'Cool-down',
      sets: [seedSet({ durationSec: 5 * 60, intensity: 'Easy' }, 'cooldown')],
    }),
  ],
}

/** One-off plan of the first workout. */
export const seedOverrides: ScheduleOverride[] = [
  {
    ...rowMeta(SEED_IDS.firstWorkoutOneOff),
    date: SEED_ONE_OFF_DATE,
    ruleId: null,
    action: 'add',
    workoutId: SEED_IDS.firstWorkout,
  },
]
