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

alter table connections
  add column if not exists messaging_channel text check (messaging_channel in ('messages', 'whatsapp')),
  add column if not exists messaging_address text,
  add column if not exists messaging_chat_id text;
create unique index if not exists one_active_messaging_address
  on connections(messaging_channel, messaging_address)
  where device = 'phone' and verified_at is not null and revoked_at is null;

create table if not exists phone_invites (
  session_id uuid primary key references sessions(id) on delete cascade,
  code_hash text not null unique,
  expires_at timestamptz not null,
  connection_id uuid references connections(id) on delete set null
);
alter table phone_invites enable row level security;

-- Serialize claims for the same code and for an identity moving to a new session.
create or replace function claim_phone_invite(p_hash text, p_channel text, p_address text, p_phone text, p_chat text)
returns setof connections language plpgsql set search_path = public as $$
declare
  invite phone_invites%rowtype;
  linked connections%rowtype;
  claimed_at timestamptz;
begin
  select * into invite from phone_invites where code_hash = p_hash for update;
  if not found then return; end if;

  perform pg_advisory_xact_lock(hashtextextended('bodi-phone:' || coalesce(p_phone, p_channel || ':' || p_address), 0));
  claimed_at := clock_timestamp();
  if invite.expires_at <= claimed_at or not exists (
    select 1 from sessions where id = invite.session_id and expires_at > claimed_at
  ) then return; end if;

  if invite.connection_id is not null then
    return query select * from connections where id = invite.connection_id and revoked_at is null
      and messaging_channel = p_channel and messaging_address = p_address;
    return;
  end if;

  update connections set revoked_at = claimed_at
    where device = 'phone' and revoked_at is null
    and (session_id = invite.session_id or phone_e164 = p_phone
      or (messaging_channel = p_channel and messaging_address = p_address));
  insert into connections (session_id, device, phone_e164, consent_at, verified_at, messaging_channel, messaging_address, messaging_chat_id)
    values (invite.session_id, 'phone', p_phone, claimed_at, claimed_at, p_channel, p_address, p_chat)
    returning * into linked;
  update phone_invites set connection_id = linked.id where session_id = invite.session_id;
  return next linked;
end;
$$;
revoke execute on function claim_phone_invite(text, text, text, text, text) from public, anon, authenticated;
grant execute on function claim_phone_invite(text, text, text, text, text) to service_role;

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
  status text not null default 'pending' check (status in ('draft','pending','executed','failed')),
  source text not null default 'web',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  acked_at timestamptz,
  error text,
  provider_message_id text unique
);
alter table commands
  drop constraint if exists commands_type_check,
  add constraint commands_type_check check (type in ('setup_workspace','start_focus','start_break','stop_focus','agent_task')),
  drop constraint if exists commands_status_check,
  add constraint commands_status_check check (status in ('draft','pending','executed','failed'));
create index if not exists commands_session_status on commands(session_id, status);

-- Deny all anonymous access: RLS on, no policies. Server uses the service role.
alter table sessions enable row level security;
alter table connections enable row level security;
alter table events enable row level security;
alter table commands enable row level security;

-- Bodi uses the Data API with the server key. Grant access explicitly for
-- projects that do not automatically expose new tables to service_role.
grant usage on schema public to service_role;
grant select, insert, update on public.sessions, public.connections, public.commands to service_role;
grant select, insert on public.events to service_role;
grant select, insert, update, delete on public.phone_invites to service_role;

-- Cleanup of expired guest data (run manually or via pg_cron after the demo).
create or replace function cleanup_expired_guests() returns void language sql as $$
  delete from sessions where expires_at < now();
$$;

-- Diagnostics: last inbound webhook per channel (result code only, no message content).
create table if not exists webhook_hits (
  channel text primary key,
  result text not null,
  received_at timestamptz not null default now()
);
alter table webhook_hits enable row level security;
grant all on table webhook_hits to service_role;

-- Workspaces. There is no sign-up or password: a visitor who agrees to the Terms gets a private
-- workspace tied to their browser by a long-lived cookie (user_logins). The extension and phone
-- pair to its one long-lived session, and each focus block is a run of events inside it, so the
-- dashboard history survives across many lock-ins.
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  name text check (name is null or char_length(name) between 1 and 80),
  terms_version text not null,
  terms_accepted_at timestamptz not null,
  onboarded_at timestamptz,
  current_session_id uuid references sessions(id) on delete set null,
  created_at timestamptz not null default now()
);
-- Earlier drafts of this table had email and password columns.
drop index if exists users_email;
alter table users drop column if exists email;
alter table users drop column if exists password_hash;
alter table users alter column name drop not null;

-- How the user wants Bodi to sound (Settings → Bodi's personality). Optional; Bodi's default voice when null.
alter table users add column if not exists personality text check (personality is null or char_length(personality) between 1 and 300);
alter table sessions add column if not exists user_id uuid references users(id) on delete cascade;
create index if not exists sessions_user on sessions(user_id) where user_id is not null;
create index if not exists events_session_occurred on events(session_id, occurred_at desc);

-- Credentials for the optional per-file Google Drive integration.
create table if not exists google_drive_connections (
  user_id uuid primary key references users(id) on delete cascade,
  id uuid not null,
  encrypted_token text not null
);
alter table google_drive_connections enable row level security;
revoke all on public.google_drive_connections from public, anon, authenticated;
grant select, insert, update, delete on public.google_drive_connections to service_role;

-- OAuth credentials for optional work and study connections.
create table if not exists service_connections (
  user_id uuid not null references users(id) on delete cascade,
  provider text not null check (provider in ('classroom','meet','slack')),
  id uuid not null,
  encrypted_token text not null,
  primary key (user_id, provider)
);
alter table service_connections enable row level security;
revoke all on public.service_connections from public, anon, authenticated;
grant select, insert, update, delete on public.service_connections to service_role;

create table if not exists user_logins (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists user_logins_user on user_logins(user_id);

alter table users enable row level security;
alter table user_logins enable row level security;
grant select, insert, update, delete on public.users, public.user_logins to service_role;
grant delete on public.sessions to service_role;

-- Guest sessions expire; workspaces are kept until their owner deletes them (or their login lapses).
-- A workspace whose browser cookie has lapsed can't be reached any more, so it goes too (its sessions cascade).
create or replace function cleanup_expired_guests() returns void language sql as $$
  delete from sessions where expires_at < now() and user_id is null;
  delete from users u where u.created_at < now() - interval '1 day'
    and not exists (select 1 from user_logins l where l.user_id = u.id and l.expires_at > now());
  delete from user_logins where expires_at < now();
$$;

-- Private invite-only groups. The workspace cookie is checked by the app before using these functions.
create table if not exists group_challenges (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  invite_code text not null unique check (invite_code ~ '^[ABCDEFGHJKMNPQRSTVWXYZ0-9]{12}$')
);

create table if not exists group_challenge_members (
  challenge_id uuid not null references group_challenges(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (challenge_id, user_id)
);
create index if not exists group_challenge_members_user on group_challenge_members(user_id);
create index if not exists group_challenges_owner on group_challenges(owner_id);
create index if not exists events_challenge_finishes on events(session_id, occurred_at)
  where data ? 'lockinStartedAt';

create or replace function create_group_challenge(p_user uuid, p_name text, p_code text)
returns uuid language sql as $$
  with new_group as (
    insert into group_challenges(owner_id, name, invite_code) values (p_user, p_name, p_code)
    on conflict (invite_code) do nothing returning id
  )
  insert into group_challenge_members(challenge_id, user_id) select id, p_user from new_group
  returning challenge_id;
$$;

create or replace function join_group_challenge(p_user uuid, p_code text)
returns uuid language sql as $$
  with target as (
    select id from group_challenges where invite_code = p_code
  ), joined as (
    insert into group_challenge_members(challenge_id, user_id) select id, p_user from target
    on conflict (challenge_id, user_id) do nothing
  )
  select id from target;
$$;

create or replace function list_group_challenges(p_user uuid)
returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', g.id, 'name', g.name, 'inviteCode', g.invite_code, 'members', board.members
  ) order by mine.joined_at desc, g.id), '[]'::jsonb)
  from group_challenge_members mine
  join group_challenges g on g.id = mine.challenge_id
  cross join lateral (
    select jsonb_agg(jsonb_build_object(
      'id', u.id, 'name', u.name, 'lockIns', score.total, 'joinedAt', m.joined_at, 'focusing',
      coalesce(s.status = 'active' and s.ends_at > now() and s.expires_at > now(), false)
    ) order by score.total desc, m.joined_at, u.id) as members
    from group_challenge_members m
    join users u on u.id = m.user_id
    left join sessions s on s.id = u.current_session_id and s.user_id = u.id
    cross join lateral (
      select count(*) as total from (
        select owned.id, (e.data->>'lockinStartedAt')::timestamptz as started_at
        from sessions owned
        join events e on e.session_id = owned.id
        where owned.user_id = u.id and e.occurred_at between m.joined_at and now()
          and e.data ? 'lockinStartedAt'
          and (e.data->>'lockinFinishedAt')::timestamptz >= m.joined_at
        union
        -- The countdown can expire while a member has Bodi closed.
        select s.id, s.started_at
        where s.status = 'active' and s.expires_at > now()
          and s.ends_at between m.joined_at and now()
          and lower(s.task) not in ('setting up bodi', 'getting started')
      ) timers
    ) score
    where m.challenge_id = g.id
  ) board
  where mine.user_id = p_user;
$$;
alter table group_challenges enable row level security;
alter table group_challenge_members enable row level security;
grant select, insert on group_challenges, group_challenge_members to service_role;
revoke execute on function create_group_challenge(uuid, text, text), join_group_challenge(uuid, text), list_group_challenges(uuid) from public, anon, authenticated;
grant execute on function create_group_challenge(uuid, text, text), join_group_challenge(uuid, text), list_group_challenges(uuid) to service_role;

-- Phone users: one row per person who has ever texted Bodi through Linq (Apple Messages or
-- WhatsApp), so the row count is the number of phone users. Only who and when, never what they said.
--   select count(*) from phone_users;
create table if not exists phone_users (
  sender text primary key,
  channel text not null check (channel in ('messages', 'whatsapp')),
  first_seen_at timestamptz not null default now(),
  last_message_at timestamptz not null default now()
);
-- Backfill everyone who already linked a phone before this table existed.
insert into phone_users (sender, channel, first_seen_at, last_message_at)
select coalesce(phone_e164, messaging_address), min(coalesce(messaging_channel, 'messages')),
  min(coalesce(verified_at, created_at)), max(coalesce(last_seen_at, verified_at, created_at))
from connections
where device = 'phone' and verified_at is not null and coalesce(phone_e164, messaging_address) is not null
group by coalesce(phone_e164, messaging_address)
on conflict (sender) do nothing;
alter table phone_users enable row level security;
grant select, insert, update on table phone_users to service_role;
