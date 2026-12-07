# Workout

A personal workout app: design workouts on the computer, run them on the phone
at the gym. It covers strength, cardio, mobility, yoga and climbing, with
weighted progressions, intervals, a planner/calendar, a hands-free player
(countdowns, 3-2-1 beeps, wake lock) and history with personal records.

- **Local-first.** All data lives in the browser (IndexedDB), so the app works
  fully offline and with no account at all.
- **Optional sync.** With a (free) Supabase project, data syncs between
  devices in the background: email + password login, last write wins,
  media files in private storage.
- **Installable.** It's a PWA: add it to the iPhone home screen and it runs
  full screen and offline.

Product spec: [`docs/SPEC.md`](docs/SPEC.md). Architecture: [`docs/PLAN.md`](docs/PLAN.md).

## Local development

Requires Node 20+ and npm.

```sh
npm install
npm run dev            # http://localhost:5173 (PORT=5180 npm run dev for another port)
npm run test           # unit tests (vitest)
npm run lint           # type check
npm run build          # production build (+ service worker) into dist/
npm run preview        # serve the production build
npm run e2e            # Playwright smoke tests (starts the dev server)
```

Without Supabase env vars the app runs local-only, and **Settings** says
"Sync off". To enable sync, follow the steps below.

## Setup (owner)

Repository: <https://github.com/m4nuC/workout_app> (`git@github.com:m4nuC/workout_app.git`).

Checklist — the first two are done:

- [x] 1. Supabase project created
- [x] 2. Database tables created (first migration pasted in the SQL editor)
- [ ] 3. Auth settings
- [ ] 4. `.env.local` for local development
- [ ] 5. Create your account in the app
- [ ] 6. Deploy: GitHub secrets + `vercel link` (then every push to `main` deploys)
- [ ] 7. Install on the iPhone

### 1. Create a Supabase project

Sign in at <https://supabase.com> → **New project**. Choose a name, a database
password (keep it: the deploy workflow needs it) and the closest region.

### 2. Create the database tables

The first time, either paste
[`supabase/migrations/20261206120000_init.sql`](supabase/migrations/20261206120000_init.sql)
into **SQL Editor** → **New query** → **Run**, or let the deploy workflow
(step 6) apply it. The script is idempotent, so doing both is harmless.

It creates the tables (each row belongs to one user, enforced by row level
security), a trigger used for conflict handling, and a private Storage bucket
`media` where each user can only access their own folder.

After that, never paste again: see [Changing the database](#changing-the-database).

### 3. Auth settings

1. **Authentication → Sign In / Providers → Email**: keep Email enabled.
   - To skip the confirmation email, turn **Confirm email** off. If you
     leave it on, open the link in the email you receive after creating
     the account, then sign in in the app.
2. **Authentication → URL Configuration**: set **Site URL** to your
   deployed URL (e.g. `https://your-app.vercel.app`) so confirmation links
   open the app. (Come back to this after the first deploy.)

### 4. Environment variables (local development)

In **Project Settings → API** (or **Connect**), copy the **Project URL** and
the **anon / publishable** key (never the `service_role` / secret key). Create
`.env.local` at the repo root (it is gitignored):

```sh
VITE_SUPABASE_URL=https://xxxxxxxxxxxx.supabase.co
VITE_SUPABASE_ANON_KEY=eyJhbGciOi...   # or sb_publishable_...
```

Restart `npm run dev`. Settings now shows a sign-in form.

### 5. Create your account

Open the app → **Settings** → **Create account** with your email and a
password. Data already on the device (including anything entered before
signing in) is uploaded on the first sync.

Recommended once your account exists: **Authentication → Sign In /
Providers** → turn off **Allow new users to sign up**, so nobody else can
create accounts on your project. (Other accounts could never see your data
anyway; RLS keeps every user to their own rows and files.)

Signing in turns on sync; it is not a lock screen. Each device keeps its own
copy of the data and shows it without signing in.

### 6. Deploy (GitHub Actions → Supabase + Vercel)

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every push and
pull request: typecheck, unit tests, build, browser tests. On pushes to
`main`, once those pass, it:

1. applies any new file in `supabase/migrations/` to the Supabase project
   (`supabase db push --remote` — only migrations not yet recorded there are run);
2. builds the app with the Supabase keys and deploys it to Vercel.

Until all the secrets below exist, the deploy part is skipped with a warning
(the checks still run).

One-time setup:

1. Create the Vercel project **without connecting it to Git** (otherwise
   Vercel also deploys on its own): run `npx vercel link` in the repo and
   answer the prompts. It writes `.vercel/project.json` (gitignored)
   containing `orgId` and `projectId`.
2. In the GitHub repo → **Settings → Secrets and variables → Actions → New
   repository secret**, add:

   | Secret | Where to find it |
   | --- | --- |
   | `SUPABASE_ACCESS_TOKEN` | Supabase dashboard → Account → Access tokens |
   | `SUPABASE_PROJECT_REF` | The id in the project's dashboard URL |
   | `SUPABASE_DB_PASSWORD` | The database password chosen in step 1 (reset it under Project Settings → Database if lost) |
   | `VITE_SUPABASE_URL` | Project Settings → API → Project URL |
   | `VITE_SUPABASE_ANON_KEY` | Project Settings → API → anon / publishable key |
   | `VERCEL_TOKEN` | Vercel → Account Settings → Tokens |
   | `VERCEL_ORG_ID` | `orgId` in `.vercel/project.json` |
   | `VERCEL_PROJECT_ID` | `projectId` in `.vercel/project.json` |

   Or from a terminal, one per secret: `gh secret set VERCEL_TOKEN` (it
   prompts for the value).
3. Push to `main` (or re-run the latest workflow from the **Actions** tab).
4. Set the Supabase **Site URL** (step 3) to the Vercel URL.

The first deploy re-runs the migration that was pasted by hand; it is
idempotent, so nothing changes. To record it as applied without running it:
`npx supabase link --project-ref <ref>` then
`npx supabase migration repair --remote --status applied 20261206120000`.

Without GitHub Actions: import the repo on <https://vercel.com> (**Add New →
Project**), add the two `VITE_SUPABASE_*` variables under **Environment
Variables**, and deploy; [`vercel.json`](vercel.json) holds the build
settings, the SPA rewrite and the service-worker cache headers. Migrations
are then applied by hand with `npx supabase db push --remote`.

### Changing the database

Schema changes are new timestamped files in `supabase/migrations/`; existing
files are never edited. They are applied automatically by the deploy
workflow, before the new app version goes live, or by hand:

```sh
npx supabase login                       # once
npx supabase link --project-ref <ref>    # once
npx supabase db push --remote            # applies pending migrations only
```

Migrations change structure only; existing rows stay in place. Most app
changes (screens, timers, calendar) need no migration.

### 7. Install on the iPhone home screen

1. Open the deployed URL in **Safari** on the iPhone.
2. Tap **Share** → **Add to Home Screen** → **Add**.
3. Launch **Workout** from the home screen: it opens full screen. Go to
   **Settings** and sign in once (the home-screen app has its own storage,
   separate from Safari's).

The app keeps working offline once it has been opened. Updates install in
the background after a new deploy and apply the next time the app is
launched (a workout in progress is never reloaded).

## How sync works

- The UI reads and writes only IndexedDB (Dexie). Every row has a client
  uuid, `createdAt`, `updatedAt`, `deletedAt` (soft delete) and a local
  `dirty` flag.
- The sync engine (`src/sync/`) runs on app start, after sign-in, when the
  device comes back online or to the foreground, every minute while open,
  a couple of seconds after local changes, and on **Sync now**. Runs never
  overlap (also across tabs).
- **Pull** first: rows changed on the server since the last pull (per table,
  by a server-assigned `synced_at` cursor, paginated), then **push** dirty
  rows with upsert. Conflicts are resolved by last write wins on
  `updatedAt`, on the device and on the server (a trigger ignores older
  writes). Deletions are soft, so they sync like edits.
- **Media**: photos/videos are uploaded to `media/<user_id>/<media_id>`;
  other devices download images after a sync and videos when first shown.
- Starter data uses fixed ids and an old timestamp, so a second device that
  seeded on its own merges with the account instead of duplicating it.
- Signing out keeps all local data. Signing in to a *different* account on
  the same device uploads this device's data into that account.

Settings also has **Export JSON** (full backup), **Export set logs (CSV)** and
**Import JSON** (merges by id; newer changes win).

### Testing sync locally (optional)

With Docker running:

```sh
npx supabase start                      # applies supabase/migrations
SUPABASE_IT_URL=http://127.0.0.1:54321 SUPABASE_IT_ANON_KEY=<anon key printed above> \
  npx vitest run src/sync/supabase.integration.test.ts
npx supabase stop
```
