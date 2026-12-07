// Shared data model. See docs/PLAN.md "Data model".
// Dates: ISO strings for timestamps, 'YYYY-MM-DD' (local) for calendar days.

export type TrackingMode = 'weighted' | 'reps' | 'distance' | 'duration' | 'hold' | 'climb'

export const TRACKING_MODES: { id: TrackingMode; label: string }[] = [
  { id: 'weighted', label: 'Weighted' },
  { id: 'reps', label: 'Bodyweight reps' },
  { id: 'distance', label: 'Steady by distance' },
  { id: 'duration', label: 'Steady by duration' },
  { id: 'hold', label: 'Timed hold' },
  { id: 'climb', label: 'Climbing' },
]

export const DEFAULT_CATEGORIES = ['Strength', 'Cardio', 'Mobility', 'Yoga', 'Climbing', 'Other']

/** Fields common to every synced row. */
export interface Row {
  id: string // uuid v4, client-generated
  createdAt: string // ISO
  updatedAt: string // ISO
  deletedAt: string | null // soft delete; repositories filter these out
  dirty: 0 | 1 // local-only: 1 = needs push (set by repositories, cleared by sync)
}

/** The fields of a row type without the Row bookkeeping fields. */
export type RowData<T extends Row> = Omit<T, keyof Row>

export interface Exercise extends Row {
  name: string
  category: string
  mode: TrackingMode
  description: string
  tags: string[]
  videoUrl: string | null
  maxWeightKg: number | null // weighted
  loadIncrementKg: number // weighted, default 2.5
  perSide: boolean // hold
}

export interface Media extends Row {
  exerciseId: string
  kind: 'image' | 'video'
  mimeType: string
  sortOrder: number
  storagePath: string | null // set once uploaded to Supabase Storage
  // Blob lives in the local-only Dexie table `mediaBlobs` {id, blob} (same id).
}

export interface MediaBlob {
  id: string // = Media.id
  blob: Blob
}

export interface Workout extends Row {
  name: string
  note: string
  items: WorkoutItem[]
}

export type WorkoutItem = Block | Group

export interface Group {
  kind: 'group'
  id: string
  name: string
  rounds: number
  restBetweenRoundsSec: number
  blocks: Block[]
}

export interface Block {
  kind: 'block'
  id: string
  exerciseId: string
  note: string
  sets: PlannedSet[]
  restBetweenSetsSec: number
  restAfterSec: number
  activeRest: boolean
  restIntensity: string // label shown during rest (e.g. "easy pedalling")
  progression: ProgressionConfig | null // weighted only; sets are (re)generated from it
}

export type SetType = 'warmup' | 'work' | 'cooldown'

export interface PlannedSet {
  id: string
  type: SetType
  reps?: number
  weightKg?: number
  pctOfMax?: number
  durationSec?: number
  distanceM?: number
  intensity?: string
  grade?: string
  attempts?: number
  overridden?: boolean // user edited a generated value; regeneration keeps it
}

export type ProgressionScheme = 'flat' | 'progressive' | 'degressive' | 'pyramid' | 'custom'

export interface ProgressionConfig {
  scheme: ProgressionScheme
  workSets: number
  warmupSets: number
  startPct: number
  endPct: number // pyramid: endPct = top
  startReps: number
  endReps: number // pyramid: reps at the top set
  custom?: { pct: number; reps: number }[]
}

export type SessionStatus = 'active' | 'done' | 'abandoned'

export interface Session extends Row {
  workoutId: string | null
  workoutName: string
  items: WorkoutItem[] // frozen snapshot, editable for ad-hoc
  status: SessionStatus
  startedAt: string
  endedAt: string | null
  plannedDate: string | null // 'YYYY-MM-DD' occurrence it fulfils
  note: string
  player: PlayerState | null // resume state (owned by WP-C); null when done
}

/**
 * Player resume state, persisted on the session. Timestamp based so timers
 * survive reload / phone lock. WP-C owns the semantics and may add optional
 * fields (additive change only).
 */
export interface PlayerState {
  stepIndex: number // index into buildTimeline(session.items, ...)
  stepStartedAtMs: number // epoch ms when the current step started
  pausedAtMs: number | null // epoch ms when paused, null when running
  pausedTotalMs: number // total paused time over the whole session
  stepAdjustSec: number // +/- adjustments to the current step (rest ±15 s)
  // Optional fields added by WP-C (see src/features/player/machine.ts):
  startedAtMs?: number // epoch ms of the Start tap
  stepPausedMs?: number // paused time within the current step
  finishedAtMs?: number | null // epoch ms the last step ended / workout ended; null while running
  targets?: Record<string, SetValues> // live adjustments of upcoming sets, key `${blockId}:${setId}:${round}`
}

export interface SetLog extends Row {
  sessionId: string
  exerciseId: string
  blockId: string
  setId: string
  round: number // 1-based, for groups (1 for plain blocks)
  order: number // position in the session timeline
  setType: SetType
  mode: TrackingMode
  planned: SetValues
  actual: SetValues
  workSec: number
  restSec: number | null // rest actually taken after this set
  startedAt: string
  completedAt: string
  skipped: boolean
  note: string
}

export interface SetValues {
  reps?: number
  weightKg?: number
  durationSec?: number
  distanceM?: number
  calories?: number
  avgWatts?: number
  intensity?: string
  grade?: string
  attempts?: number
  sent?: boolean
  rpe?: number
  completed?: boolean // hold: held for the full planned time (added by WP-C)
}

export interface ScheduleRule extends Row {
  workoutId: string
  weekdays: number[] // ISO 1=Mon … 7=Sun
  intervalWeeks: number
  startDate: string // 'YYYY-MM-DD'
  endDate: string | null // 'YYYY-MM-DD', inclusive
}

export type OverrideAction = 'skip' | 'replace' | 'add'

export interface ScheduleOverride extends Row {
  date: string // 'YYYY-MM-DD'
  ruleId: string | null // null for one-offs
  action: OverrideAction
  workoutId: string | null // for replace / add
}
// "Move" = skip on the original date + add on the new date.
// "Edit rule from today" = set endDate=yesterday on the old rule + create a new rule.

/** One planned workout on one day, produced by schedule.occurrences(). */
export interface Occurrence {
  date: string // 'YYYY-MM-DD'
  workoutId: string
  ruleId: string | null
  overrideId: string | null // the replace/add override that produced it
}

/** One flattened step of a workout, produced by timeline.buildTimeline(). */
export interface Step {
  index: number // position in the timeline
  kind: 'work' | 'rest'
  restKind?: 'betweenSets' | 'afterBlock' | 'betweenRounds' // rest steps only
  // For rest steps blockId/setId/exerciseId/round refer to the work step just before.
  blockId: string
  setId: string
  round: number // 1-based
  rounds: number // total rounds of the enclosing group (1 for plain blocks)
  exerciseId: string
  mode: TrackingMode
  setType: SetType
  setNumber: number // 1-based within the block ("set n of N")
  setCount: number
  planned: SetValues // planned values of the set (rest: of the set just finished)
  durationSec?: number // work: planned duration (duration/hold); rest: rest length
  auto: boolean // work: ends by itself at zero; rest: auto-advances into the next work step
  active?: boolean // rest only: active rest
  intensity?: string // work: set intensity; rest: rest intensity label
  label: string // work: exercise name; rest: "Rest" / "Active rest" / "Rest between rounds"
}

/** Key/value settings (local-only `kv` table). */
export interface KvEntry {
  key: string
  value: unknown
}
