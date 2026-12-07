# Implementation plan

Read `docs/SPEC.md` first. This file fixes the architecture, the shared
contracts, and who owns which files.

## Stack

- Vite + React + TypeScript (strict), React Router, Tailwind CSS v4.
- **Dexie** (IndexedDB) is the single source of truth for the UI
  (`dexie-react-hooks` `useLiveQuery`). Every screen reads/writes Dexie only.
- **Sync** module mirrors Dexie ⇄ Supabase (Postgres + Storage + Auth) in the
  background. The app must work fully with no Supabase env vars (sync disabled).
- `vite-plugin-pwa` for install + offline app shell.
- Vitest for unit tests (domain logic must be tested), Playwright (chromium)
  for e2e smoke tests.
- Other deps pre-installed by the foundation: `date-fns`, `zustand`,
  `lucide-react`, `recharts`, `@dnd-kit/core` + `@dnd-kit/sortable`,
  `@supabase/supabase-js`, `clsx`, `fake-indexeddb` (tests).
- Package manager: **npm**. Feature agents must NOT add/remove dependencies or
  edit `package.json`, lockfile, vite/ts/tailwind config; if something is
  missing, report it in the final message instead. **Single exception:** WP-E
  may edit the `VitePWA({...})` block inside `vite.config.ts` (manifest, icons,
  workbox options) and add icon files under `public/`.
- Installed versions (WP-0): Vite 8, React 19, TypeScript 7 (`strict`),
  react-router 8 (single `react-router` package; `RouterProvider` from
  `react-router/dom`), Tailwind 4 (`@tailwindcss/vite`, theme in
  `src/index.css`), Dexie 4, vite-plugin-pwa 2, Vitest 5, Playwright 1.65,
  recharts 3, @dnd-kit core 6 / sortable 10 / utilities 3, zustand 5,
  date-fns 4, lucide-react, clsx, @testing-library/react 16 (+ `/dom`), jsdom.
- Scripts: `npm run dev` (port = `PORT` env, default 5173, strict),
  `build` (tsc + vite build), `test` (vitest run), `lint` (tsc --noEmit),
  `e2e` (playwright; `PORT` env for webServer + baseURL, reuses a running
  server). Run your e2e on your own port: `PORT=5181 npm run e2e -- e2e/library.spec.ts`.
  `e2e/global-setup.ts` aborts with a clear error if the server on that port
  is not this app (page title "Workout") — another project may own 5173.
- Vitest: default environment `node`; component/hook tests start with
  `// @vitest-environment jsdom`. `src/test/setup.ts` loads
  `fake-indexeddb/auto` everywhere; `resetDb()` (`src/test/db.ts`) gives a
  fresh DB (`beforeEach(resetDb)`); `makeLog()` (`src/test/factories.ts`)
  builds SetLogs. Tests live next to the code as `*.test.ts(x)` under `src/`.
- Import alias `@/` = `src/` (e.g. `import { Page } from '@/ui'`).

## Layout and ownership

```
src/
  domain/        types + pure logic (foundation)          — read-only for features
  db/            Dexie schema + repositories (foundation) — read-only for features
  ui/            shared UI kit (foundation)               — read-only for features
  app/           shell, router, nav (foundation)          — read-only for features
  features/
    library/     WP-A
    workouts/    WP-B
    player/      WP-C
    planner/     WP-D  (Today, Calendar, rules/overrides)
    history/     WP-D  (session detail/edit, session list)
    settings/    WP-E  (login, sync status, export, preferences)
  sync/          WP-E
  test/          test helpers (foundation)                — read-only for features
supabase/migrations/   WP-E
e2e/<feature>.spec.ts  one file per work package
docs/
```

Rule: a feature agent edits only its own folders (+ its e2e file). If a change
to `domain/`, `db/`, `ui/` or `app/` is truly required, make the smallest
additive change (new export, never changing existing signatures) and list it in
the final report. Never edit another feature's folder; link to other features
only through routes.

## Routes (foundation creates all with placeholder pages living in the feature folders)

Every page component is the **default export** of its file (see
`src/app/README.md`). Unknown paths render a NotFound page inside the shell.

| Path | Page component (file) | Owner |
| --- | --- | --- |
| `/` | `features/planner/TodayPage.tsx` | D |
| `/calendar` | `features/planner/CalendarPage.tsx` | D |
| `/schedule` | `features/planner/SchedulePage.tsx` (rules list/editor) | D |
| `/sessions/:sessionId` | `features/history/SessionPage.tsx` | D |
| `/workouts` | `features/workouts/WorkoutsPage.tsx` | B |
| `/workouts/:workoutId` | `features/workouts/WorkoutEditorPage.tsx` (`new` = create) | B |
| `/library` | `features/library/LibraryPage.tsx` | A |
| `/library/:exerciseId` | `features/library/ExercisePage.tsx` | A |
| `/library/:exerciseId/edit` | `features/library/ExerciseEditPage.tsx` (`new` = create) | A |
| `/play/:sessionId` | `features/player/PlayerPage.tsx` (full screen, no nav) | C |
| `/play/:sessionId/summary` | `features/player/SummaryPage.tsx` | C |
| `/settings` | `features/settings/SettingsPage.tsx` | E |

Bottom nav (phone) / side nav (≥ md): Today, Calendar, Workouts, Library,
Settings.

Cross-feature entry points (exported by foundation in `src/db/actions.ts` so
features don't import each other):
- `startSession({ workoutId?, plannedDate? }): Promise<sessionId>` — creates a
  `Session` (status `active`) with a frozen snapshot of the workout, then the
  caller navigates to `/play/:id`. `workoutId` omitted = empty ad-hoc session.
- `getActiveSession()` / `useActiveSession()` — for the resume banner.
- Shared pickers in `src/ui/`: `ExercisePicker` (modal: search + pick an
  exercise), `WorkoutPicker`. Foundation implements them on top of Dexie.

## Data model (`src/domain/types.ts`)

All synced rows: `id: string` (uuid v4, client-generated), `createdAt`,
`updatedAt` (ISO strings), `deletedAt: string | null` (soft delete — all
queries filter it out), and a local-only `dirty: 0 | 1` flag set by the
repositories on every write (cleared by sync).

```ts
type TrackingMode = 'weighted' | 'reps' | 'distance' | 'duration' | 'hold' | 'climb'

interface Exercise extends Row {
  name: string; category: string; mode: TrackingMode
  description: string; tags: string[]; videoUrl: string | null
  maxWeightKg: number | null; loadIncrementKg: number   // weighted
  perSide: boolean                                       // hold
}

interface Media extends Row {
  exerciseId: string; kind: 'image' | 'video'; mimeType: string
  sortOrder: number
  storagePath: string | null      // set once uploaded to Supabase Storage
  // Blob lives in a separate local-only Dexie table `mediaBlobs` {id, blob}
}

interface Workout extends Row { name: string; note: string; items: WorkoutItem[] }
type WorkoutItem = Block | Group
interface Group { kind: 'group'; id: string; name: string; rounds: number
                  restBetweenRoundsSec: number; blocks: Block[] }
interface Block {
  kind: 'block'; id: string; exerciseId: string; note: string
  sets: PlannedSet[]
  restBetweenSetsSec: number; restAfterSec: number
  activeRest: boolean; restIntensity: string      // label shown during rest
  progression: ProgressionConfig | null           // weighted only; sets are (re)generated from it
}
interface PlannedSet {
  id: string; type: 'warmup' | 'work' | 'cooldown'
  reps?: number; weightKg?: number; pctOfMax?: number
  durationSec?: number; distanceM?: number; intensity?: string
  grade?: string; attempts?: number
  overridden?: boolean        // user edited a generated value; regeneration keeps it
}
interface ProgressionConfig {
  scheme: 'flat' | 'progressive' | 'degressive' | 'pyramid' | 'custom'
  workSets: number; warmupSets: number
  startPct: number; endPct: number        // pyramid: endPct = top
  startReps: number; endReps: number
  custom?: { pct: number; reps: number }[]
}

interface Session extends Row {
  workoutId: string | null; workoutName: string
  items: WorkoutItem[]                    // frozen snapshot, editable for ad-hoc
  status: 'active' | 'done' | 'abandoned'
  startedAt: string; endedAt: string | null
  plannedDate: string | null              // 'YYYY-MM-DD' occurrence it fulfils
  note: string
  player: PlayerState | null              // resume state, see WP-C; null when done
}

interface SetLog extends Row {
  sessionId: string; exerciseId: string; blockId: string; setId: string
  round: number                // 1-based, for groups
  order: number                // position in the session timeline
  setType: 'warmup' | 'work' | 'cooldown'; mode: TrackingMode
  planned: SetValues; actual: SetValues
  workSec: number; restSec: number | null   // rest actually taken after this set
  startedAt: string; completedAt: string
  skipped: boolean; note: string
}
interface SetValues {
  reps?: number; weightKg?: number; durationSec?: number; distanceM?: number
  calories?: number; avgWatts?: number; intensity?: string
  grade?: string; attempts?: number; sent?: boolean; rpe?: number
}

interface ScheduleRule extends Row {
  workoutId: string; weekdays: number[]   // ISO 1=Mon … 7=Sun
  intervalWeeks: number; startDate: string; endDate: string | null  // 'YYYY-MM-DD'
}
interface ScheduleOverride extends Row {
  date: string                            // 'YYYY-MM-DD'
  ruleId: string | null                   // null for one-offs
  action: 'skip' | 'replace' | 'add'
  workoutId: string | null                // for replace / add
}
// "Move" = skip on the original date + add on the new date.
// "Edit rule from today" = set endDate=yesterday on the old rule + create a new rule.
```

Additions made by WP-0 in `types.ts` (all named types above are unchanged):
`Row` (the common fields), `RowData<T>` (= T without Row fields),
`TRACKING_MODES` (id + label), `DEFAULT_CATEGORIES`, `SetType`,
`ProgressionScheme`, `SessionStatus`, `OverrideAction`, `MediaBlob`,
`KvEntry`, `Occurrence`, `Step`, and a concrete `PlayerState` (owned by WP-C,
extend additively):

```ts
interface PlayerState {
  stepIndex: number              // index into buildTimeline(session.items, …)
  stepStartedAtMs: number        // epoch ms the current step started
  pausedAtMs: number | null
  pausedTotalMs: number
  stepAdjustSec: number          // ±15 s adjustments of the current rest
}
interface Step {
  index: number; kind: 'work' | 'rest'
  restKind?: 'betweenSets' | 'afterBlock' | 'betweenRounds'
  blockId: string; setId: string; round: number; rounds: number
  exerciseId: string; mode: TrackingMode; setType: SetType
  setNumber: number; setCount: number          // "set n of N"
  planned: SetValues; durationSec?: number
  auto: boolean; active?: boolean; intensity?: string; label: string
}
```

Local-only (not synced): `mediaBlobs`, `kv` (settings: sound on/off, last sync
timestamps, categories list).

## Pure logic (`src/domain/`, all unit-tested by the foundation)

- `progression.ts` — `generateSets(config, maxWeightKg, incrementKg, previous?) : PlannedSet[]`
  (schemes, warm-ups, rounding, keeps `overridden` sets), `defaultConfig(scheme)`,
  `roundToIncrement`.
- `timeline.ts` — `buildTimeline(items, exercisesById): Step[]` flattening
  blocks/groups/rounds into ordered `Step`s
  (`{ kind: 'work' | 'rest', blockId, setId, round, exerciseId, planned,
  durationSec?, auto: boolean, active?, intensity?, label }`);
  `estimateDurationSec(items, exercisesById)`. A work step is `auto` when the
  mode is `duration`/`hold` with a `durationSec`; a rest step is `auto`
  (auto-advance at zero) when the next work step is `auto`.
- `schedule.ts` — `occurrences(rules, overrides, from, to): Occurrence[]`
  (`{ date, workoutId, ruleId | null, overrideId | null }`), applying
  interval, start/end, skip/replace/add.
- `records.ts` — `epley1RM`, `recordsFor(mode, logs)`, `seriesFor(mode, logs)`
  (chart points), `detectNewRecords(sessionLogs, previousLogs)`,
  `suggestMaxUpdate`, `suggestIncrement`.
- `format.ts` — `formatDuration`, `formatPace`, `formatWeight`, `formatDistance`,
  date helpers (`toDateKey`).
- `presets.ts` — interval presets (4×4, Tabata, EMOM) returning Block fragments.
- `seed.ts` — starter exercises + the first workout from SPEC §8, with a
  one-off schedule on 2026-12-07. Seeded once on first launch if the DB is empty
  (deterministic ids so two devices seeding independently converge).

### As built (WP-0) — `src/domain` (barrel `@/domain`)

- `workout.ts` (added): `newId()`, `newPlannedSet(type?, values?)`,
  `newBlock(exerciseId, values?)` (defaults: rest 90 s between sets, 120 s
  after), `newGroup(values?)` (3 rounds, 90 s between rounds),
  `allBlocks(items)`, `cloneItems(items)` / `cloneBlock` / `cloneGroup` (fresh
  ids), `plannedToValues(set): SetValues`.
- `progression.ts`: `defaultConfig(scheme)`, `generateSets(config, maxKg|null,
  incrementKg, previous?)`, `roundToIncrement(v, inc)`, `workingTargets(config)`,
  `PROGRESSION_SCHEMES`. Pyramid = linear ladder start→top, climbed on even
  rungs and descended on odd ones (70/75/80/85 → 70, 80, 85, 75). Warm-ups:
  40 %→80 % of the first working set's weight (one warm-up = 60 %), reps
  10→3. Previous sets at the same position (type + index) keep their id;
  `overridden` ones are kept verbatim; previous cooldown sets are kept. No max
  → `weightKg` omitted.
- `timeline.ts`: `buildTimeline(items, exercisesById)`,
  `estimateDurationSec(items, exercisesById)`, `estimateStepSec(step)`,
  `estimateWorkSec(mode, planned)` (reps: max(30 s, 4 s/rep); distance
  0.3 s/m; climb 120 s/attempt). Rules: rest between sets; block's
  `restAfterSec` after its last set; in a group the last block of a round uses
  `restBetweenRoundsSec` instead, and after the final round the last block's
  `restAfterSec` is the rest after the group; 0-s rests and the trailing rest
  of the workout are dropped. Rest steps carry the ids of the set just done.
  Missing exercise → label "Unknown exercise", mode inferred from the set.
- `schedule.ts`: `occurrences(rules, overrides, from, to)`, `ruleMatches(rule,
  date)`. Interval weeks = calendar weeks (Mon–Sun) since the week of
  startDate. Override `ruleId: null` on skip/replace applies to every rule
  occurrence that day. Soft-deleted rows ignored.
- `records.ts`: `epley1RM(w, reps)` (1 rep → w), `countingLogs(logs)` (no
  warm-up / skipped / deleted), `recordsFor(mode, logs): PersonalRecord[]`
  (`key` e.g. `mostRepsAtWeight:80`, `bestTimeForDistance:2000`),
  `seriesFor(mode, logs): SeriesPoint[]` (one point per session, oldest
  first; value keys in `SERIES_KEYS[mode]`), `gradeRank(grade)` (V-scale,
  Font/French, YDS), `detectNewRecords(sessionLogs, previousLogs): NewRecord[]`
  (grouped per exercise; only records that strictly beat an existing previous
  record of the same key), `suggestMaxUpdate(currentMaxKg, logs, incrementKg)`
  → `{proposedMaxKg, currentMaxKg, fromLogId, weightKg, reps} | null`,
  `suggestIncrement(sessionLogsOfExercise, incrementKg)` → kg | null.
- `format.ts`: `formatDuration(sec)` (`m:ss` / `h:mm:ss`, negative = overrun),
  `formatDurationHuman(sec)` ("1 h 40 min"), `parseDuration(text)`,
  `formatPace(sec, m, per=1000|500)`, `formatWeight(kg)`,
  `formatDistance(m)`, `trimNumber`, `toDateKey(date|iso)`, `fromDateKey`,
  `todayKey()`, `addDaysToKey(key, n)`, `formatDateShort` ("Mon 7 Dec"),
  `formatDateLong`.
- `presets.ts`: `INTERVAL_PRESETS`, `presetFragment(id, {minutes?})`,
  `applyPreset(block, id, opts?)`; ids `norwegian4x4 | tabata | emom`.
- `seed.ts`: `seedExercises` (15, every mode), `seedFirstWorkout`,
  `seedOverrides`, `SEED_IDS`, `SEED_WORKOUT_NAME`, `SEED_ONE_OFF_DATE`.
  Seed rows use the fixed timestamp `2026-01-01T00:00:00.000Z` (so any real
  edit wins last-write-wins) and `dirty: 1`. The first workout totals exactly
  1 h 40 (no rest between blocks) and flattens to an all-`auto` timeline.

## Repositories (`src/db/`)

`db.ts` Dexie schema; `repo.ts` generic helpers that stamp `updatedAt`,
`dirty=1`, soft-delete; typed modules `exercises`, `media`, `workouts`,
`sessions`, `setLogs`, `schedule`, `kv`, each exporting async functions and
`useXxx` live-query hooks (e.g. `useExercises()`, `useExercise(id)`,
`useSetLogsForExercise(id)`, `useSessions(range)`, `useLastPerformance(exerciseId)`).

### As built (WP-0) — `src/db` (barrel `@/db`)

Dexie database name `workout-app`; tables `exercises`, `media`, `workouts`,
`sessions`, `setLogs`, `scheduleRules`, `scheduleOverrides` (synced, listed in
`SYNCED_TABLES`), `mediaBlobs`, `kv` (local-only). All repository writes stamp
`updatedAt` + `dirty: 1`; all reads drop soft-deleted rows. Hooks return
`undefined` while loading. The sync engine (WP-E) may read/write `db.*`
directly (e.g. to clear `dirty` or apply pulled rows without re-dirtying).

- `repo.ts`: `nowIso()`, `isAlive(row)`, `insertRow(table, data)`,
  `updateRow(table, id, changes)` (throws if missing), `putRow(table, row)`,
  `softDeleteRow(table, id)`, `getRow(table, id)`, `listRows(table)`,
  `listRowsWhere(table, index, value)`.
- `exercises.ts`: `listExercises()` (by name), `getExercise(id)`,
  `createExercise(input: {name, mode, …optional})` (defaults via
  `exerciseDefaults`: category Other, increment 2.5, …),
  `updateExercise(id, changes)`, `deleteExercise(id)`, `getExercisesById()`;
  hooks `useExercises()`, `useExercise(id)`, `useExercisesById()`.
- `media.ts`: `listMedia(exerciseId)` (by sortOrder), `getMedia(id)`,
  `addMedia(exerciseId, blob)` (row + local blob, kind from MIME),
  `updateMedia(id, changes)`, `deleteMedia(id)` (soft delete + drop blob),
  `getMediaBlob(id)`, `putMediaBlob(id, blob)`; hooks `useMedia(exerciseId)`,
  `useMediaBlob(id)`, `useMediaUrl(id)` (object URL, auto-revoked).
- `workouts.ts`: `listWorkouts()` (by name), `getWorkout(id)`,
  `createWorkout({name, note?, items?})`, `updateWorkout(id, changes)`,
  `saveWorkout(workout)` (whole row, for autosave), `duplicateWorkout(id)`
  (" (copy)", fresh item ids), `deleteWorkout(id)`; hooks `useWorkouts()`,
  `useWorkout(id)`.
- `sessions.ts`: `DateRange = {from?, to?}` ('YYYY-MM-DD', local start day),
  `listSessions(range?)` (newest first), `getSession(id)`,
  `updateSession(id, changes)`, `saveSession(session)`,
  `finishSession(id, changes?)` (status done, endedAt now, player null),
  `deleteSession(id)` (also soft-deletes its logs); hooks
  `useSessions(range?)`, `useSession(id)`.
- `setLogs.ts`: `addSetLog(input)`, `getSetLog(id)`, `updateSetLog(id, changes)`,
  `deleteSetLog(id)`, `listSetLogsForSession(sessionId)` (by order),
  `listSetLogsForExercise(exerciseId)` (newest first),
  `getLastPerformance(exerciseId, excludeSessionId?)` → `{session, logs}`;
  hooks `useSetLogsForSession(id)`, `useSetLogsForExercise(id)`,
  `useLastPerformance(exerciseId, excludeSessionId?)` (`null` = never done).
- `schedule.ts`: `listRules()`, `getRule(id)`, `createRule(input)`,
  `updateRule(id, changes)`, `deleteRule(id)`, `listOverrides(range?)`,
  `createOverride(input)`, `updateOverride(id, changes)`,
  `deleteOverride(id)`, `listOccurrences(from, to)`; hooks `useRules()`,
  `useRule(id)`, `useOverrides(range?)`, `useOccurrences(from, to)`.
- `kv.ts`: `getKv(key)`, `setKv(key, value)`, `deleteKv(key)`,
  `useKv(key, fallback)`, `getCategories()`, `useCategories()`; typed keys in
  `KvValues` (`soundEnabled`, `categories`, `seededAt`; any other string key
  is `unknown`).
- `actions.ts`: `startSession({workoutId?, plannedDate?})` → id (snapshot of
  the workout; weighted blocks with a progression are regenerated from the
  exercise's current max, keeping overridden sets; ad-hoc sessions are named
  "Quick workout"), `getActiveSession()` (most recent `active`),
  `useActiveSession()` (`null` = none).
- `seed.ts`: `seedIfEmpty()` — runs once per device (kv `seededAt`), only if
  the exercises table is empty; called from `src/main.tsx`.

## Work packages

**WP-0 Foundation (sequential, first).** Scaffold, configs, Tailwind theme
(dark, high-contrast, large tap targets), everything under `domain/`, `db/`,
`ui/` (Button, IconButton, Input, NumberStepper, Select, Modal/Sheet, Card,
Chip, Tabs, EmptyState, ConfirmDialog, Page header, DurationInput mm:ss,
ExercisePicker, WorkoutPicker; also added: LinkButton, TextArea, Field,
Switch, Page — props documented in `src/ui/README.md`), `app/` shell + router + nav, placeholder pages
for every route, seed, vitest + playwright config (`PORT` env for the dev
server so agents can run in parallel), one passing e2e (`e2e/shell.spec.ts`).
`npm run build`, `npm run test`, `npm run lint` (tsc --noEmit) must pass.

**WP-A Library** — list/search/filter, create/edit/delete exercise, media
upload (file input with camera capture, blobs → `mediaBlobs`, image downscale
to ≤ 1600 px), YouTube link embed, exercise page with records, history list,
chart (recharts) per mode, max-weight edit.

**WP-B Builder** — workouts list (duplicate, delete, start), editor: add block
via ExercisePicker, per-mode set editor, progression config with live computed
table, overrides, rests incl. active rest, groups/rounds, drag reorder,
presets, duration estimate, notes. Autosave.

**WP-C Player** — `PlayerState` machine persisted on the session (timestamp
based), work/rest screens, auto-advance, beeps (Web Audio), wake lock, result
form per mode prefilled, last-time display, pause, skip, end, add exercise on
the fly (ad-hoc), resume after reload, writes `SetLog`s, summary page with
records + proposals (apply max update).

**WP-D Planner & history** — Today page (planned, next 7 days, resume banner,
quick start), Calendar month view (planned/done/missed), day sheet with
skip/replace/move/add, Schedule page for recurring rules (create, edit-from-
today, end), session page (view/edit/delete logs, note), sessions list.

**WP-E Sync, auth, PWA, settings** — SQL migration (tables mirror the types,
snake_case, jsonb for nested, RLS `user_id = auth.uid()`, private `media`
bucket with per-user folder policy), Supabase client from
`VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY`, email+password login in
Settings, sync engine (push dirty rows via upsert, pull `updated_at >
lastPulled` per table, last-write-wins on `updatedAt`, soft deletes, media
blob upload/download on demand, triggers: app start, online event, interval,
after writes debounced, manual button), sync status UI, JSON/CSV export +
JSON import, preferences (sound), PWA manifest/icons/service worker (WP-0
left a minimal working `VitePWA` config — autoUpdate, generateSW, SVG icon
only, SW in production builds only — to be completed with PNG icons etc.),
`README.md` with Supabase + Vercel setup steps.

**Integration (lead).** Full build/test/e2e, cross-feature walkthrough of the
first workout on a phone viewport, fix seams.

## Definition of done for every package

- `npx tsc --noEmit` clean for your files; `npm run test` passes; your e2e spec
  passes against your own dev server port.
- Works at 390 px wide (phone) and on desktop; no horizontal scroll.
- Verified in a real browser (Playwright), not just compiled.
- Final report: what was built, what was verified and how, anything skipped or
  uncertain, any change made outside your folders.
