-- Bodi schema. Run in the Supabase SQL editor for new or existing Bodi databases.
create extension if not exists pgcrypto;

create table if not exists sessions (
  id uuid primary key default gen_random_uuid(),
  web_token_hash text unique not null,
  task text not null check (char_length(task) between 1 and 200),
  duration int not null check (duration between 1 and 90),
  status text not null check (status in ('active','break','completed','stopped')),
  started_at timestamptz not null,
  ends_at timestamptz not null,
  expires_at timestamptz not null,
  pairing_hash text unique,
  pairing_expires_at timestamptz,
  pairing_used_at timestamptz,
  last_reminder_at timestamptz,
  reminder_count int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists connections (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references sessions(id) on delete cascade,
  device text not null check (device in ('extension','phone')),
  token_hash text unique,
  phone_e164 text,
  verified_at timestamptz,
  consent_at timestamptz,
  revoked_at timestamptz,
  last_seen_at timestamptz,
  vision_enabled boolean not null default false,
  verify_code_hash text,
  verify_expires_at timestamptz,
  verify_attempts int not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists one_active_extension on connections(session_id) where device = 'extension' and revoked_at is null;
create unique index if not exists one_active_phone on connections(phone_e164) where device = 'phone' and verified_at is not null and revoked_at is null;
create index if not exists connections_session on connections(session_id);

create table if not exists events (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references sessions(id) on delete cascade,
  event_id uuid not null,
  type text not null,
  data jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (session_id, event_id)
);
create index if not exists events_session_created on events(session_id, created_at desc);

create table if not exists commands (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references sessions(id) on delete cascade,
  type text not null check (type in ('setup_workspace','start_focus','start_break','stop_focus','agent_task')),
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending','executed','failed')),
  source text not null default 'web',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  acked_at timestamptz,
  error text,
  provider_message_id text unique
);
create index if not exists commands_session_status on commands(session_id, status);

-- Existing databases may still have the constraint from before the Chrome agent.
alter table public.commands
  drop constraint if exists commands_type_check,
  add constraint commands_type_check check (type in ('setup_workspace','start_focus','start_break','stop_focus','agent_task'));

-- Deny all anonymous access: RLS on, no policies. Server uses the service role.
alter table sessions enable row level security;
alter table connections enable row level security;
alter table events enable row level security;
alter table commands enable row level security;

-- New Supabase projects require explicit Data API grants.
grant select, insert, update on table public.sessions, public.connections, public.events, public.commands to service_role;

-- Cleanup of expired guest data (run manually or via pg_cron after the demo).
create or replace function cleanup_expired_guests() returns void language sql as $$
  delete from sessions where expires_at < now();
$$;
