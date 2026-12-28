-- Three Little Circles: cross-device sync
--
-- Run this once in the Supabase SQL editor (Database > SQL Editor > New query),
-- after schema.sql. It is safe to run again; every statement is idempotent.
--
-- What it sets up:
--   * public.progress_sync  one row per signed-in account holding that
--     account's progress document (found marks, badges, reports)
--   * row-level security so a signed-in account can read and write only its
--     own row. An anonymous user, which is what every install is until its
--     owner signs in with an email address, can do nothing here, and neither
--     can the plain anon role.
--   * a size cap, and a server-set updated_at the app uses to notice that
--     another device wrote first
--
-- The design is in the design note "Three Little Circles cross-device sync"
-- in the consolelogic-ops repository.

-- ---------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------
create table if not exists public.progress_sync (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  data       jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default clock_timestamp(),

  constraint progress_sync_data_is_object check (jsonb_typeof(data) = 'object'),
  -- A full set of finds, badges, and reports is a few tens of kilobytes.
  -- 256 KB leaves plenty of room and stops one account storing a lot more.
  constraint progress_sync_data_size check (octet_length(data::text) <= 262144)
);

-- updated_at is set by the server on every write, so a client cannot forge it
-- and the app can compare it to detect that another device wrote first. The
-- owner and creation time never change.
create or replace function public.touch_progress_sync()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.user_id := old.user_id;
  new.created_at := old.created_at;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

revoke execute on function public.touch_progress_sync() from public, anon, authenticated;

drop trigger if exists progress_sync_touch on public.progress_sync;
create trigger progress_sync_touch
  before update on public.progress_sync
  for each row execute function public.touch_progress_sync();

-- ---------------------------------------------------------------------------
-- Row-level security
--
-- Anonymous Supabase users also hold the authenticated role, so the policies
-- check the is_anonymous claim in the sign-in token as well. Only a user who
-- has signed in with an email address gets through.
-- ---------------------------------------------------------------------------
alter table public.progress_sync enable row level security;

revoke all on public.progress_sync from public, anon, authenticated;
grant select, insert, update, delete on public.progress_sync to authenticated;

drop policy if exists "account can read its progress" on public.progress_sync;
create policy "account can read its progress"
  on public.progress_sync
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    and coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false) = false
  );

drop policy if exists "account can save its progress" on public.progress_sync;
create policy "account can save its progress"
  on public.progress_sync
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false) = false
  );

drop policy if exists "account can update its progress" on public.progress_sync;
create policy "account can update its progress"
  on public.progress_sync
  for update
  to authenticated
  using (
    user_id = (select auth.uid())
    and coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false) = false
  )
  with check (
    user_id = (select auth.uid())
    and coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false) = false
  );

drop policy if exists "account can delete its progress" on public.progress_sync;
create policy "account can delete its progress"
  on public.progress_sync
  for delete
  to authenticated
  using (
    user_id = (select auth.uid())
    and coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false) = false
  );
