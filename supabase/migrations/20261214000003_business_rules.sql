-- Triggers that enforce the weekly rhythm. Staff and system actions are exempt.

create or replace function private.touch() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
create trigger touch before update on public.teams        for each row execute function private.touch();
create trigger touch before update on public.pull_entries for each row execute function private.touch();
create trigger touch before update on public.interviews   for each row execute function private.touch();
create trigger touch before update on public.tests        for each row execute function private.touch();
create trigger touch before update on public.unit_econ    for each row execute function private.touch();

-- Company and week never move; founders can't touch a week after its workshop.
create or replace function private.guard_week() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_end_user() then return coalesce(new, old); end if;
  if tg_op = 'UPDATE' and (new.team_id <> old.team_id or new.week <> old.week) then
    raise exception 'Company and week can''t be changed';
  end if;
  if private.is_staff() then return coalesce(new, old); end if;
  if now() > private.lock_at(coalesce(new.team_id, old.team_id), coalesce(new.week, old.week)) then
    raise exception 'Week % is locked after its Wednesday workshop', coalesce(new.week, old.week);
  end if;
  return coalesce(new, old);
end $$;
create trigger guard before insert or update on public.pull_entries for each row execute function private.guard_week();
create trigger guard before insert or update or delete on public.interviews for each row execute function private.guard_week();
create trigger guard before insert or update on public.unit_econ for each row execute function private.guard_week();

-- Weekly entries: founders can submit but not un-submit; the server sets the time.
create or replace function private.guard_pull() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_end_user() or private.is_staff() then return new; end if;
  if tg_op = 'INSERT' then new.submitted_at := null; return new; end if;
  if old.submitted_at is not null and new.submitted_at is null then
    raise exception 'A submitted entry can''t be un-submitted';
  end if;
  if old.submitted_at is null and new.submitted_at is not null then new.submitted_at := now(); end if;
  if old.submitted_at is not null then new.submitted_at := old.submitted_at; end if;
  return new;
end $$;
create trigger guard_pull before insert or update on public.pull_entries for each row execute function private.guard_pull();

-- Conversations get a company-sequential code (C-01, C-02, ...) that never changes.
create or replace function private.interview_code() returns trigger
language plpgsql security definer set search_path = '' as $$
declare nxt int;
begin
  perform pg_advisory_xact_lock(hashtext(new.team_id::text));
  select coalesce(max(substring(code from 3)::int), 0) + 1 into nxt
    from public.interviews where team_id = new.team_id;
  new.code := 'C-' || lpad(nxt::text, 2, '0');
  return new;
end $$;
create trigger code before insert on public.interviews for each row execute function private.interview_code();
create or replace function private.interview_code_fixed() returns trigger
language plpgsql set search_path = '' as $$
begin new.code := old.code; return new; end $$;
create trigger code_fixed before update on public.interviews for each row execute function private.interview_code_fixed();

-- Tests: setup locks on save; close-out locks on close; interview tests are tallied, not typed.
create or replace function private.guard_test() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_end_user() then return coalesce(new, old); end if;
  if tg_op = 'UPDATE' and (new.team_id <> old.team_id or new.week <> old.week) then
    raise exception 'Company and week can''t be changed';
  end if;
  if private.is_staff() then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then
    if now() >= private.week_start(old.team_id, old.week) then
      raise exception 'A test can''t be deleted after it starts';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if now() > private.lock_at(new.team_id, new.week) then
      raise exception 'Week % is locked after its Wednesday workshop', new.week;
    end if;
    new.closed_at := null; new.surprise := ''; new.meaning := ''; new.evidence := '';
    new.reached := null; new.got := null;
    return new;
  end if;
  if old.closed_at is not null then raise exception 'This test is closed out and locked'; end if;
  if (new.method, new.kind, new.name, new.element, new.design, new.prediction, new.action, new.n, new.pass, new.measures)
     is distinct from
     (old.method, old.kind, old.name, old.element, old.design, old.prediction, old.action, old.n, old.pass, old.measures) then
    raise exception 'Test setup is locked once saved';
  end if;
  if new.method = 'iv' then new.reached := null; new.got := null; end if;
  if new.closed_at is not null then
    if new.method = 'prac' and (new.reached is null or new.got is null) then
      raise exception 'Enter people reached and actions taken before closing out';
    end if;
    new.closed_at := now();
  end if;
  return new;
end $$;
create trigger guard before insert or update or delete on public.tests for each row execute function private.guard_test();

revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.my_team(), private.my_cohort(), private.is_staff(), private.can_see_team(uuid) to authenticated;
