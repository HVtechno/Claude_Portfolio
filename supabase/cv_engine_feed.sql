-- CV Studio · daily job search ("Today"). Run once in Supabase -> SQL Editor.
-- Owner-only tables (RLS on, no policies: only the server's service-role key can read or write them).

create table if not exists public.cv_feed_settings (id int primary key, data jsonb not null, updated_at timestamptz not null default now());
create table if not exists public.cv_feed_jobs (id text primary key, key text not null, found_at timestamptz not null default now(), status text not null default 'new', data jsonb not null);
create index if not exists cv_feed_jobs_found on public.cv_feed_jobs (found_at desc);
create index if not exists cv_feed_jobs_key on public.cv_feed_jobs (key);
create table if not exists public.cv_feed_companies (name text primary key, data jsonb not null);
create table if not exists public.cv_push_subs (endpoint text primary key, data jsonb not null);
create table if not exists public.cv_feed_usage (month text primary key, serpent_calls int not null default 0, serpent_usd numeric not null default 0, openai_usd numeric not null default 0);

alter table public.cv_feed_settings enable row level security;
alter table public.cv_feed_jobs enable row level security;
alter table public.cv_feed_companies enable row level security;
alter table public.cv_push_subs enable row level security;
alter table public.cv_feed_usage enable row level security;

-- The alarm clock: pg_cron (schedule) + pg_net (calls the Studio). Both are built into Supabase.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- Replaces all CV Studio alarms with the given list. An empty list = nothing scheduled at all (job search off).
create or replace function public.cv_feed_schedule(p_jobs jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare j jsonb; n text;
begin
  for n in select jobname from cron.job where jobname like 'cv-feed-%' loop
    perform cron.unschedule(n);
  end loop;
  for j in select * from jsonb_array_elements(coalesce(p_jobs, '[]'::jsonb)) loop
    if (j->>'name') not like 'cv-feed-%' then raise exception 'bad job name'; end if;
    perform cron.schedule(j->>'name', j->>'cron', format(
      'select net.http_post(url := %L, headers := %L::jsonb, body := %L::jsonb, timeout_milliseconds := 10000)',
      j->>'url', j->>'headers', j->>'body'));
  end loop;
end $$;

create or replace function public.cv_feed_schedules() returns table(jobname text, schedule text)
language sql security definer set search_path = public as $$
  select jobname::text, schedule::text from cron.job where jobname like 'cv-feed-%' order by jobname;
$$;

revoke all on function public.cv_feed_schedule(jsonb) from public, anon, authenticated;
revoke all on function public.cv_feed_schedules() from public, anon, authenticated;
grant execute on function public.cv_feed_schedule(jsonb) to service_role;
grant execute on function public.cv_feed_schedules() to service_role;
