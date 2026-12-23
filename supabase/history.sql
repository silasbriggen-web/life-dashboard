-- Life dashboard: history of the cloud copy (Audit 3, 23 Dec 2026). PREPARED, NOT RUN YET.
-- Every time a device overwrites (or deletes) your app_state row, the old version is kept here, the latest 30
-- per user. With it, any state that once reached the cloud can be brought back, whatever a device did later.
-- Run once in Supabase → SQL Editor → New query → Run. Safe to run again. Nothing in the app depends on it.
-- Size: one copy is about as big as a backup file (typically well below 1 MB), so 30 copies stay small.

create table if not exists public.app_state_history (
  id         bigserial primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  state      jsonb not null,
  updated_at timestamptz not null,           -- when this version was saved by a device
  replaced_at timestamptz not null default now(),
  how        text not null                    -- 'update' or 'delete'
);
create index if not exists app_state_history_user on public.app_state_history (user_id, replaced_at desc);

-- runs with the owner's rights (users cannot write to the history themselves)
create or replace function public.keep_app_state_history() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- the account itself is being deleted (cascade): keep nothing, so the deletion is not blocked
  if tg_op = 'DELETE' and not exists (select 1 from auth.users u where u.id = old.user_id) then
    return null;
  end if;
  if tg_op = 'DELETE' or old.state is distinct from new.state then
    insert into public.app_state_history (user_id, state, updated_at, how)
    values (old.user_id, old.state, old.updated_at, lower(tg_op));
    delete from public.app_state_history h
     where h.user_id = old.user_id
       and h.id not in (select id from public.app_state_history
                         where user_id = old.user_id order by replaced_at desc, id desc limit 30);
  end if;
  return null;
end $$;

drop trigger if exists app_state_history on public.app_state;
create trigger app_state_history after update or delete on public.app_state
  for each row execute function public.keep_app_state_history();

-- Row Level Security: you can read your own history, nobody can change it through the API
alter table public.app_state_history enable row level security;
drop policy if exists "own history read" on public.app_state_history;
create policy "own history read" on public.app_state_history
  for select to authenticated
  using ((select auth.uid()) = user_id);
revoke insert, update, delete on public.app_state_history from anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Getting a version back (SQL Editor; the editor runs as owner):
--   1) list:   select id, updated_at, replaced_at, how,
--                     jsonb_array_length(state->'sessions') as sessions,
--                     (select count(*) from jsonb_object_keys(state->'days')) as days
--                from public.app_state_history order by replaced_at desc limit 30;
--   2) export: select state from public.app_state_history where id = <id>;
--      copy the JSON into the app: Settings → Backup → Restore (preview first, Undo afterwards).
--      Restoring through the app (not by writing app_state directly) makes every device take it over cleanly.
