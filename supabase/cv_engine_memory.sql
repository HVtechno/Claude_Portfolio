-- Run once in Supabase → SQL Editor (after cv_engine.sql). Storage for "Close the gaps":
-- what the engine has learned from your answers, and the terms it added to its dictionary.
-- Separate from your CV tables: nothing here is ever written to /cv or the CV draft.
-- Same security model: Row Level Security ON, no policies -> only the server (service role).

create table if not exists public.cv_engine_memory (
  key text primary key,            -- skill id (e.g. "delta") or "?term"
  data jsonb not null,             -- your answer: yes / a little / no / evidence, where, your words, the line
  updated_at timestamptz not null default now()
);

create table if not exists public.cv_engine_terms (
  term text primary key,           -- lower-case term as jobs write it
  data jsonb not null,             -- label, maps_to, category, related, approved/ignored
  updated_at timestamptz not null default now()
);

alter table public.cv_engine_memory enable row level security;
alter table public.cv_engine_terms enable row level security;
