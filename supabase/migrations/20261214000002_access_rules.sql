-- Who can see and change what. Founders: their own company. Staff: every company in the program.

-- ---------- helpers (owner rights so policies don't recurse) ----------
create or replace function private.my_team() returns uuid
language sql stable security definer set search_path = '' as $$
  select team_id from public.members where user_id = auth.uid()
$$;
create or replace function private.my_cohort() returns uuid
language sql stable security definer set search_path = '' as $$
  select cohort_id from public.members where user_id = auth.uid()
$$;
create or replace function private.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select role = 'staff' from public.members where user_id = auth.uid()), false)
$$;
create or replace function private.can_see_team(t uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select t = private.my_team()
      or (private.is_staff() and exists (
            select 1 from public.teams where id = t and cohort_id = private.my_cohort()))
$$;
-- Week w runs from start_date + 7(w-1) (a Thursday) through the Wednesday workshop at start_date + 7w - 1.
-- A week locks for founders at the end of its workshop day, Eastern. Week 0 (the starting
-- hypothesis, written at the first workshop) stays open until Week 1's workshop.
create or replace function private.lock_at(t uuid, w int) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select ((c.start_date + greatest(w, 1) * 7 - 1)::timestamp + interval '23 hours 59 minutes') at time zone 'America/New_York'
  from public.teams tm join public.cohorts c on c.id = tm.cohort_id where tm.id = t
$$;
create or replace function private.week_start(t uuid, w int) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select ((c.start_date + (w - 1) * 7)::timestamp) at time zone 'America/New_York'
  from public.teams tm join public.cohorts c on c.id = tm.cohort_id where tm.id = t
$$;
-- True for requests from signed-in (or signed-out) users; false for the service role,
-- the dashboard and migrations, which the lock rules must not block.
create or replace function private.is_end_user() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::json->>'role', '') in ('authenticated', 'anon')
$$;

revoke all on all functions in schema private from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.my_team(), private.my_cohort(), private.is_staff(), private.can_see_team(uuid) to authenticated;

-- ---------- row-level security everywhere ----------
alter table public.cohorts      enable row level security;
alter table public.teams        enable row level security;
alter table public.members      enable row level security;
alter table public.pull_entries enable row level security;
alter table public.interviews   enable row level security;
alter table public.tests        enable row level security;
alter table public.unit_econ    enable row level security;

-- Nobody signed out gets anything.
revoke all on all tables in schema public from anon;
revoke truncate, trigger, references on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke truncate, trigger, references on tables from anon, authenticated;

-- program settings: read your own; staff edit
create policy cohort_read on public.cohorts for select to authenticated
  using (id = (select private.my_cohort()));
create policy cohort_edit on public.cohorts for update to authenticated
  using (id = (select private.my_cohort()) and (select private.is_staff()));
revoke insert, delete on public.cohorts from authenticated;

-- companies: your own, or every company in the program if staff
create policy team_read on public.teams for select to authenticated
  using ((select private.can_see_team(id)));
create policy team_edit on public.teams for update to authenticated
  using ((select private.can_see_team(id))) with check ((select private.can_see_team(id)));
revoke insert, delete, update on public.teams from authenticated;
grant update (name, venture, website, stage, meet, channel, why_us, omtm_metric, omtm_measure, omtm_target) on public.teams to authenticated;

-- members: yourself, your co-founders, or everyone in the program if staff.
-- must_change_password is deliberately not updatable by users (see the password migration).
create policy member_read on public.members for select to authenticated
  using (user_id = (select auth.uid())
         or team_id = (select private.my_team())
         or ((select private.is_staff()) and cohort_id = (select private.my_cohort())));
create policy member_edit_self on public.members for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke insert, delete, update on public.members from authenticated;
grant update (name, phone, brings) on public.members to authenticated;

-- company-owned work: same rule on all four tables
do $$
declare tbl text;
begin
  foreach tbl in array array['pull_entries', 'interviews', 'tests', 'unit_econ'] loop
    execute format('create policy %1$s_read on public.%1$s for select to authenticated using ((select private.can_see_team(team_id)))', tbl);
    execute format('create policy %1$s_insert on public.%1$s for insert to authenticated with check (team_id = (select private.my_team()))', tbl);
    execute format('create policy %1$s_update on public.%1$s for update to authenticated using ((select private.can_see_team(team_id))) with check ((select private.can_see_team(team_id)))', tbl);
    -- Weekly entries are never deleted; they are the history.
    if tbl <> 'pull_entries' then
      execute format('create policy %1$s_delete on public.%1$s for delete to authenticated using (team_id = (select private.my_team()))', tbl);
    end if;
  end loop;
end $$;
revoke delete on public.pull_entries from authenticated;
