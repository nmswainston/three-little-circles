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
--   * public.purge_account_data  the cleanup the delete-account function
--     runs before it deletes a user: it takes the account's id off the
--     photos it sent (the photos are kept) and deletes its "Still there?"
--     reports. Only the service role can call it.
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

-- ---------------------------------------------------------------------------
-- Account deletion: the cleanup that runs before the user is deleted
--
-- Deleting a user takes its progress row above with it, because of the
-- foreign key. Two other things name the account with no foreign key behind
-- them, so nothing clears them unless this function does:
--
--   * Photos. Storage records who uploaded each file. A photo sent while the
--     phone held a session, whether an anonymous one from a "Still there?"
--     report or a signed-in one, names that user as its owner. Supabase's
--     documentation says a user who owns Storage objects cannot be deleted
--     at all. Storage's own migrations dropped the rule behind that in 2023,
--     and where it is gone the delete goes through and leaves the dead
--     account's id on the photo. Clearing the owner first is right in both
--     cases. The file and its row are kept: the privacy policy says photos
--     are removed on request, not with the account. Never delete from
--     storage.objects in SQL. That strands the file with nothing pointing
--     at it, and current Storage versions refuse it.
--   * "Still there?" reports. confirmations.device_id holds the user id as
--     text, so nothing cascades.
--
-- It is one function so that the Edge Function
-- (supabase/functions/delete-account) and a deletion done by hand (see
-- supabase/README.md) run the same code, and so that both changes happen
-- together or not at all. Running it twice is harmless: the second run finds
-- nothing left to change.
--
-- "security invoker" means it runs with the rights of whoever calls it, not
-- of whoever created it. The service role may already update storage.objects
-- and skips row-level security, so it needs nothing more. And if the revoke
-- below were ever lost, the app's own key would still get nowhere: it has no
-- update policy on storage.objects and no delete policy on confirmations.
-- The empty search_path means every table in the body has to be written
-- with its schema, so the function cannot be pointed at a look-alike table.
-- ---------------------------------------------------------------------------
create or replace function public.purge_account_data(target_user uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  photos_released integer := 0;
  reports_deleted integer := 0;
begin
  if target_user is null then
    raise exception 'purge_account_data needs a user id';
  end if;

  -- Storage keeps the uploader in two columns: owner_id (text), and an older
  -- owner (uuid) that Supabase has marked as deprecated. Both are filled
  -- today, so both are cleared. The check is here for the day Supabase
  -- removes the old column: a statement that named a missing column would
  -- fail, and every account deletion would fail with it.
  if exists (
    select 1
    from pg_catalog.pg_attribute
    where attrelid = 'storage.objects'::regclass
      and attname = 'owner'
      and not attisdropped
  ) then
    update storage.objects
    set owner = null, owner_id = null
    where bucket_id = 'submission-photos'
      and (owner_id = target_user::text or owner = target_user);
    get diagnostics photos_released = row_count;
  else
    update storage.objects
    set owner_id = null
    where bucket_id = 'submission-photos'
      and owner_id = target_user::text;
    get diagnostics photos_released = row_count;
  end if;

  delete from public.confirmations where device_id = target_user::text;
  get diagnostics reports_deleted = row_count;

  return jsonb_build_object('photos_released', photos_released, 'reports_deleted', reports_deleted);
end;
$$;

-- A new function can be called by every role, the app's key included, until
-- that is taken away. Take it away, then give it to the one role that needs
-- it. The service role key lives only in the Edge Function and on your
-- machine, never in the app.
revoke execute on function public.purge_account_data(uuid) from public, anon, authenticated;
grant execute on function public.purge_account_data(uuid) to service_role;

-- The function deletes reports as the service role. Projects usually grant
-- that role everything in public by default, but the default depends on the
-- project's age and settings, so say it here.
grant select, delete on table public.confirmations to service_role;

-- By hand, for a deletion request that did not come through the app (the
-- steps are in supabase/README.md, "Deleting an account on request, by hand"):
--   select public.purge_account_data('<user id>');
-- It answers with how many photos it released and reports it deleted. Then
-- delete the user under Authentication > Users.
--
-- Photos a user still owns, to check before or after:
--   select name, owner_id from storage.objects
--   where bucket_id = 'submission-photos' and owner_id = '<user id>';
