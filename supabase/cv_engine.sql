-- Run once in Supabase → SQL Editor. Storage for the CV Engine (/cv/studio).
-- Same security model as cv.sql: Row Level Security ON with NO policies, so the
-- public (anon) key can't read or write anything — only the server (service role).

-- one row per tailored application (private recruiter link /cv/a/<slug>)
create table if not exists public.cv_applications (
  slug text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  data jsonb not null,
  active boolean not null default true,
  expires_at timestamptz,
  views integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- every job you check (feeds Insights: most costly gaps, market view)
create table if not exists public.cv_engine_jobs (
  id bigserial primary key,
  at timestamptz not null default now(),
  title text not null default '',
  company text not null default '',
  score integer not null default 0,
  verdict text not null default '',
  reqs text[] not null default '{}',
  unknown text[] not null default '{}'
);

alter table public.cv_applications enable row level security;
alter table public.cv_engine_jobs enable row level security;

-- atomic view counter for the recruiter page
create or replace function public.cv_app_view(p_slug text) returns void
language sql security definer set search_path = public as $$
  update public.cv_applications set views = views + 1 where slug = p_slug;
$$;
revoke all on function public.cv_app_view(text) from public, anon, authenticated;
