-- Workout app: initial schema.
-- Run once in the Supabase SQL editor (or `supabase db reset` locally).
-- Safe to re-run: every statement is idempotent.
--
-- Tables mirror the synced Dexie tables (src/domain/types.ts) in snake_case;
-- nested structures are jsonb. Every row belongs to one user (RLS).
--
-- Notes
-- * Primary key is (user_id, id): the app seeds starter rows with
--   deterministic ids on every device, so two accounts may hold the same id.
-- * updated_at is the client's last-write time (used for last-write-wins).
--   synced_at is stamped by the server on every accepted write; the client
--   pulls by synced_at, so edits made offline with an older clock are still
--   picked up by other devices.
-- * A trigger rejects (silently skips) an upsert whose updated_at is older
--   than the stored row: last-write-wins also holds on the server.

-- ---------------------------------------------------------------------------
-- Shared trigger
-- ---------------------------------------------------------------------------

create or replace function public.sync_stamp_row()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.updated_at < old.updated_at then
      return null; -- stale write: keep the newer stored row
    end if;
    new.user_id := old.user_id;
    new.created_at := old.created_at;
  end if;
  new.synced_at := clock_timestamp();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.exercises (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id uuid not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  synced_at timestamptz not null default clock_timestamp(),
  name text not null,
  category text not null default 'Other',
  mode text not null,
  description text not null default '',
  tags text[] not null default '{}',
  video_url text,
  max_weight_kg double precision,
  load_increment_kg double precision not null default 2.5,
  per_side boolean not null default false,
  primary key (user_id, id)
);

create table if not exists public.media (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id uuid not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  synced_at timestamptz not null default clock_timestamp(),
  exercise_id uuid not null,
  kind text not null,
  mime_type text not null,
  sort_order double precision not null default 0,
  storage_path text,
  primary key (user_id, id)
);

create table if not exists public.workouts (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id uuid not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  synced_at timestamptz not null default clock_timestamp(),
  name text not null,
  note text not null default '',
  items jsonb not null default '[]',
  primary key (user_id, id)
);

create table if not exists public.sessions (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id uuid not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  synced_at timestamptz not null default clock_timestamp(),
  workout_id uuid,
  workout_name text not null default '',
  items jsonb not null default '[]',
  status text not null,
  started_at timestamptz not null,
  ended_at timestamptz,
  planned_date date,
  note text not null default '',
  player jsonb,
  primary key (user_id, id)
);

create table if not exists public.set_logs (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id uuid not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  synced_at timestamptz not null default clock_timestamp(),
  session_id uuid not null,
  exercise_id uuid not null,
  block_id text not null,
  set_id text not null,
  round integer not null default 1,
  order_index double precision not null default 0, -- SetLog.order
  set_type text not null,
  mode text not null,
  planned jsonb not null default '{}',
  actual jsonb not null default '{}',
  work_sec double precision not null default 0,
  rest_sec double precision,
  started_at timestamptz not null,
  completed_at timestamptz not null,
  skipped boolean not null default false,
  note text not null default '',
  primary key (user_id, id)
);

create table if not exists public.schedule_rules (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id uuid not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  synced_at timestamptz not null default clock_timestamp(),
  workout_id uuid not null,
  weekdays integer[] not null default '{}',
  interval_weeks integer not null default 1,
  start_date date not null,
  end_date date,
  primary key (user_id, id)
);

create table if not exists public.schedule_overrides (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id uuid not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  synced_at timestamptz not null default clock_timestamp(),
  date date not null,
  rule_id uuid,
  action text not null,
  workout_id uuid,
  primary key (user_id, id)
);

-- ---------------------------------------------------------------------------
-- Indexes, triggers, grants, row level security (same for every table)
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array['exercises', 'media', 'workouts', 'sessions', 'set_logs', 'schedule_rules', 'schedule_overrides']
  loop
    execute format('create index if not exists %I on public.%I (user_id, updated_at)', t || '_user_updated_idx', t);
    execute format('create index if not exists %I on public.%I (user_id, synced_at, id)', t || '_user_synced_idx', t);

    execute format('drop trigger if exists sync_stamp_row on public.%I', t);
    execute format('create trigger sync_stamp_row before insert or update on public.%I for each row execute function public.sync_stamp_row()', t);

    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon', t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);

    execute format('drop policy if exists "Own rows: select" on public.%I', t);
    execute format('drop policy if exists "Own rows: insert" on public.%I', t);
    execute format('drop policy if exists "Own rows: update" on public.%I', t);
    execute format('drop policy if exists "Own rows: delete" on public.%I', t);
    execute format('create policy "Own rows: select" on public.%I for select to authenticated using (user_id = (select auth.uid()))', t);
    execute format('create policy "Own rows: insert" on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t);
    execute format('create policy "Own rows: update" on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('create policy "Own rows: delete" on public.%I for delete to authenticated using (user_id = (select auth.uid()))', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Storage: private bucket "media", one folder per user: media/<user_id>/<media_id>
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('media', 'media', false)
on conflict (id) do update set public = false;

drop policy if exists "Media: read own folder" on storage.objects;
drop policy if exists "Media: upload to own folder" on storage.objects;
drop policy if exists "Media: update own folder" on storage.objects;
drop policy if exists "Media: delete own folder" on storage.objects;

create policy "Media: read own folder" on storage.objects
  for select to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "Media: upload to own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "Media: update own folder" on storage.objects
  for update to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "Media: delete own folder" on storage.objects
  for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid())::text);
