-- Push reminders: run this once in Supabase → SQL Editor (after schema.sql).
-- 5-push-einrichten.ps1 creates a ready-to-paste copy with your project values filled in (push-ready.sql, not in git).
-- If you run this file by hand: replace YOUR-PROJECT-REF and YOUR-ANON-KEY at the bottom first.

-- Devices that turned reminders on
create table if not exists public.push_subs (
  endpoint   text primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  sub        jsonb not null,
  device     text,
  created_at timestamptz not null default now()
);

-- Reminder settings (times, on/off, Europe/Zurich) and the next days of the plan; the app keeps this up to date
create table if not exists public.push_prefs (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  prefs      jsonb not null default '{}'::jsonb,
  days       jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- What was already sent today (key like 'morning|2026-12-22'), so nothing goes out twice. Only the function touches it.
create table if not exists public.push_sent (
  user_id uuid not null references auth.users (id) on delete cascade,
  key     text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, key)
);

-- older version of this project: the plan table is not used any more
drop table if exists public.push_plan;

drop trigger if exists push_prefs_touch on public.push_prefs;
create trigger push_prefs_touch before insert or update on public.push_prefs
  for each row execute function public.touch_updated_at();

alter table public.push_subs enable row level security;
alter table public.push_prefs enable row level security;
alter table public.push_sent enable row level security;   -- no policy: apps can't read or write it

drop policy if exists "own subs" on public.push_subs;
create policy "own subs" on public.push_subs
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "own prefs" on public.push_prefs;
create policy "own prefs" on public.push_prefs
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Every 5 minutes (pg_cron runs in UTC, the function itself works in Europe/Zurich time):
-- call the Edge Function that checks what is due and sends it
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('push-reminders') where exists (select 1 from cron.job where jobname = 'push-reminders');
select cron.schedule(
  'push-reminders',
  '*/5 * * * *',
  $$
  select net.http_post(
    url     := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/push-reminders',
    headers := '{"Content-Type": "application/json", "Authorization": "Bearer YOUR-ANON-KEY"}'::jsonb,
    body    := '{}'::jsonb
  );
  $$
);
