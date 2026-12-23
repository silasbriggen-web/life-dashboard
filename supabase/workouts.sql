-- Life dashboard: planned workouts for the watch and Zwift (via intervals.icu), Spec 3.
-- Only needed once you want to use Settings → Workouts to watch and Zwift. Until this has run, the app and the
-- import work as before (the send step says "table does not exist yet" and ends normally).
-- Run this once in Supabase → SQL Editor → New query → Run. Safe to run again.
--
-- One row per user:
--   days  the next 7 days of workouts, written by the app (js/workout.js buildDays)
--   sent  what garmin/push_workouts.py has sent: {"2027-01-06|main": {id, hash, h, d, at, err}}, written only by
--         the script (service key). The app can read it to show "Sent to intervals.icu" / "Waiting" / the reason.

create table if not exists public.planned_workouts (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  days       jsonb not null default '{}'::jsonb,
  sent       jsonb not null default '{}'::jsonb,
  sent_at    timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.planned_workouts enable row level security;

drop policy if exists "own workouts read" on public.planned_workouts;
create policy "own workouts read" on public.planned_workouts
  for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists "own workouts insert" on public.planned_workouts;
create policy "own workouts insert" on public.planned_workouts
  for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists "own workouts update" on public.planned_workouts;
create policy "own workouts update" on public.planned_workouts
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- The app may only write user_id and days; sent and sent_at belong to the script (service key bypasses this).
revoke insert, update, delete on public.planned_workouts from anon, authenticated;
grant select on public.planned_workouts to authenticated;
grant insert (user_id, days) on public.planned_workouts to authenticated;
grant update (user_id, days) on public.planned_workouts to authenticated;

-- updated_at on every change
create or replace function public.planned_workouts_touch()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists planned_workouts_touch on public.planned_workouts;
create trigger planned_workouts_touch before update on public.planned_workouts
  for each row execute function public.planned_workouts_touch();
