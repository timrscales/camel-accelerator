-- Camel Accelerator tracker: core tables.
-- Adapted from the New Ventures Tracker. Table names are kept the same as the class version
-- so fixes can be ported between the two; in the page, "teams" are shown as companies.

create schema if not exists private;

-- One program run per Supabase project.
create table public.cohorts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  start_date date not null,              -- Thursday after the first Wednesday workshop (Week 1 day 1)
  weeks int not null default 10 check (weeks between 1 and 20),
  interviews_per_week int not null default 2 check (interviews_per_week >= 0),
  created_at timestamptz not null default now()
);
create unique index one_cohort on public.cohorts ((true));

-- A company in the program: its founder(s) sign in to it.
create table public.teams (
  id uuid primary key default gen_random_uuid(),
  cohort_id uuid not null references public.cohorts(id) on delete cascade,
  name text not null,
  venture text not null default '',        -- one-line description
  website text not null default '',
  stage text not null default '' check (stage in ('', 'idea', 'pre-revenue', 'first-revenue')),
  meet text not null default '',           -- when and where the founder meets their interns
  channel text not null default '',
  why_us text not null default '',         -- why this founder for this problem
  omtm_metric text not null default '',    -- One Metric That Matters
  omtm_measure text not null default '',   -- how it's measured
  omtm_target numeric,                     -- 30-day target
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cohort_id, name)
);

-- One row per login. Created by the roster loader, never by founders.
create table public.members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  cohort_id uuid not null references public.cohorts(id) on delete cascade,
  team_id uuid references public.teams(id) on delete set null,
  role text not null default 'founder' check (role in ('founder', 'staff')),
  email text not null,
  name text not null default '',
  phone text not null default '',
  brings text not null default '',
  must_change_password boolean not null default true,
  created_at timestamptz not null default now(),
  check (role = 'staff' or team_id is not null)
);
create index on public.members(team_id);
create index on public.members(cohort_id);

-- Weekly entry: PULL hypothesis, workshop check-in (win / challenge / goal), OMTM number.
create table public.pull_entries (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  week int not null check (week between 0 and 20),
  who text not null default '',
  project text not null default '',
  unavoidable text not null default '',
  looking text not null default '',
  lacking text not null default '',
  win text not null default '',
  challenge text not null default '',
  goal text not null default '',
  omtm_value numeric,
  learned text not null default '',
  evidence text[] not null default '{}',
  plan text not null default '',
  decisions text not null default '',
  short_reason text not null default '',
  submitted_at timestamptz,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (team_id, week)
);

-- Customer conversations.
create table public.interviews (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  code text not null,
  week int not null check (week between 0 and 20),
  held_on date,
  interviewee text not null default '',
  location text not null default '',
  conducted_by text not null default '',
  target_match text check (target_match in ('Yes', 'No')),
  scores text[] not null default '{"","","",""}',
  quotes text[] not null default '{"","","",""}',
  criterion smallint check (criterion in (0, 1)),
  criterion_quote text not null default '',
  transcript text not null default '',
  surprises text not null default '',
  notes text not null default '',
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (team_id, code),
  check (array_length(scores, 1) = 4 and array_length(quotes, 1) = 4),
  check (scores <@ array['c', 'x', 'n', '']::text[])
);
create index on public.interviews(team_id, week);

-- Optional 3-4 day tests with a kill line set up front.
create table public.tests (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  week int not null check (week between 1 and 20),
  method text not null check (method in ('iv', 'prac')),
  kind text not null default '',
  name text not null,
  element text not null,
  design text not null,
  prediction text not null,
  action text not null,
  n int not null check (n > 0),
  pass int not null check (pass > 0),
  measures text[] not null default '{}',
  reached int check (reached >= 0),
  got int check (got >= 0),
  evidence text not null default '',
  surprise text not null default '',
  meaning text not null default '',
  closed_at timestamptz,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (team_id, week),
  check (method <> 'iv' or n >= 3),
  check (measures <@ array['price', 'ctd', 'freq', 'life', 'reach', 'conv']::text[])
);

-- Optional: one snapshot of the six unit-economics numbers per company per week.
-- data: {"price":{"v":250,"m":false,"src":""}, ...}
create table public.unit_econ (
  team_id uuid not null references public.teams(id) on delete cascade,
  week int not null check (week between 1 and 20),
  data jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (team_id, week)
);
