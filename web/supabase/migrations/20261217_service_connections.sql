-- OAuth credentials for optional work and study connections.
create table if not exists service_connections (
  user_id uuid not null references users(id) on delete cascade,
  provider text not null check (provider in ('classroom','meet','slack','discord')),
  id uuid not null,
  encrypted_token text not null,
  primary key (user_id, provider)
);
alter table service_connections enable row level security;
revoke all on public.service_connections from public, anon, authenticated;
grant select, insert, update, delete on public.service_connections to service_role;
