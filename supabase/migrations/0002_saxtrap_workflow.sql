-- The Sax Trap Portal: second migration. Stays inside the saxtrap schema. Safe to run twice.
-- Adds what the product needs on top of 0001: a base caption on each beat, the "changes requested"
-- marker, beat order inside a release, timestamped comments, and a table that limits PIN attempts.

begin;

alter table saxtrap.beats add column if not exists caption text not null default '';
alter table saxtrap.beats add column if not exists hashtags text not null default '';
alter table saxtrap.beats add column if not exists changes_requested_at timestamptz;
alter table saxtrap.beats add column if not exists changes_note text not null default '';
alter table saxtrap.beats add column if not exists release_sort int not null default 0;

alter table saxtrap.comments add column if not exists at_seconds numeric(10,3);
alter table saxtrap.comments add column if not exists file_id uuid references saxtrap.files(id) on delete set null;

-- Wrong-PIN counter per client address. Rows are short-lived.
create table if not exists saxtrap.login_attempts (
  key         text primary key,
  n           int not null default 0,
  first_at    timestamptz not null default now(),
  lock_until  timestamptz
);

alter table saxtrap.login_attempts enable row level security;
revoke all on saxtrap.login_attempts from anon, authenticated;
grant all on saxtrap.login_attempts to saxtrap_app;
drop policy if exists app_all on saxtrap.login_attempts;
create policy app_all on saxtrap.login_attempts for all to saxtrap_app using (true) with check (true);

commit;
