// Dexie schema. The single source of truth for the UI.
import Dexie, { type Table } from 'dexie'
import type {
  Exercise,
  KvEntry,
  Media,
  MediaBlob,
  ScheduleOverride,
  ScheduleRule,
  Session,
  SetLog,
  Workout,
} from '../domain/types'

export const DB_NAME = 'workout-app'

export class WorkoutDB extends Dexie {
  exercises!: Table<Exercise, string>
  media!: Table<Media, string>
  workouts!: Table<Workout, string>
  sessions!: Table<Session, string>
  setLogs!: Table<SetLog, string>
  scheduleRules!: Table<ScheduleRule, string>
  scheduleOverrides!: Table<ScheduleOverride, string>
  // local-only (not synced)
  mediaBlobs!: Table<MediaBlob, string>
  kv!: Table<KvEntry, string>

  constructor(name = DB_NAME) {
    super(name)
    this.version(1).stores({
      exercises: 'id, name, category, mode, updatedAt, dirty',
      media: 'id, exerciseId, updatedAt, dirty',
      workouts: 'id, name, updatedAt, dirty',
      sessions: 'id, workoutId, status, startedAt, plannedDate, updatedAt, dirty',
      setLogs: 'id, sessionId, exerciseId, completedAt, updatedAt, dirty',
      scheduleRules: 'id, workoutId, updatedAt, dirty',
      scheduleOverrides: 'id, date, ruleId, updatedAt, dirty',
      mediaBlobs: 'id',
      kv: 'key',
    })
  }
}

export const db = new WorkoutDB()

/** The synced tables (what the sync engine mirrors to Supabase). */
export const SYNCED_TABLES = [
  'exercises',
  'media',
  'workouts',
  'sessions',
  'setLogs',
  'scheduleRules',
  'scheduleOverrides',
] as const
export type SyncedTableName = (typeof SYNCED_TABLES)[number]
