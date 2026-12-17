-- Credentials for the optional per-file Google Drive integration.
create table if not exists google_drive_connections (
  user_id uuid primary key references users(id) on delete cascade,
  id uuid not null,
  encrypted_token text not null
);
alter table google_drive_connections enable row level security;
revoke all on public.google_drive_connections from public, anon, authenticated;
grant select, insert, update, delete on public.google_drive_connections to service_role;
