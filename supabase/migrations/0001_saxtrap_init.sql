-- The Sax Trap Portal: first migration
-- Target: the shared "Real Advancement Hub Project" (ref rfddbbogqgcbstcmhepo).
-- Pattern used in that project: every app gets ITS OWN SCHEMA (bng, finance, ...) and its own storage bucket.
-- This file creates the new `saxtrap` schema, its tables, one role (`saxtrap_app`, no login yet)
-- and one new private storage bucket (`saxtrap-portal`). It adds a single row to storage.buckets and
-- otherwise never touches public, bng, finance, auth or any existing bucket. Safe to run twice.
--
-- Access model: the browser never talks to Supabase. Netlify Functions connect as the dedicated
-- Postgres role `saxtrap_app`, which can use ONLY the saxtrap schema. The project's service-role key
-- (which can read every app's data) is never given to this portal.
-- RLS is ON for every table. anon/authenticated get no policies and no grants, so the Data API
-- cannot reach these tables even if the schema were exposed by mistake.

begin;

create schema if not exists saxtrap;

-- The app's own database role. Created WITHOUT login; Azaiah turns login on and sets the password himself
-- with docs/SUPABASE-SETUP.md step 2, so the password never passes through chat or a file.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'saxtrap_app') then
    create role saxtrap_app nologin noinherit;
  end if;
end $$;
alter role saxtrap_app set search_path = saxtrap;
alter role saxtrap_app set statement_timeout = '15s';

-- Lock the schema down: only saxtrap_app and the owner can use it.
revoke all on schema saxtrap from public, anon, authenticated;
grant usage on schema saxtrap to saxtrap_app;
alter default privileges in schema saxtrap revoke all on tables from anon, authenticated;
alter default privileges in schema saxtrap revoke all on sequences from anon, authenticated;
alter default privileges in schema saxtrap revoke all on functions from anon, authenticated, public;
alter default privileges in schema saxtrap grant all on tables to saxtrap_app;
alter default privileges in schema saxtrap grant all on sequences to saxtrap_app;
alter default privileges in schema saxtrap grant execute on functions to saxtrap_app;

-- ---------- helpers ----------
create or replace function saxtrap.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------- people ----------
create table if not exists saxtrap.members (
  id          text primary key,                -- 'fred' | 'azaiah'
  name        text not null,
  title       text not null default '',        -- e.g. 'Producer', 'Visuals'
  color       text not null default '#ff2a1f',
  created_at  timestamptz not null default now()
);

-- ---------- releases (volumes, tapes, singles) ----------
create table if not exists saxtrap.releases (
  id            uuid primary key default gen_random_uuid(),
  title         text not null,
  kind          text not null default 'volume' check (kind in ('single','volume','tape','pack')),
  status        text not null default 'planning' check (status in ('planning','in_progress','released')),
  release_date  date,
  notes         text not null default '',
  cover_file_id uuid,
  created_by    text not null references saxtrap.members(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);

-- ---------- beats (the core record) ----------
create table if not exists saxtrap.beats (
  id            uuid primary key default gen_random_uuid(),
  title         text not null,
  slug          text not null,
  status        text not null default 'uploaded'
                check (status in ('uploaded','in_visuals','visuals_ready','approved','scheduled','posted')),
  bpm           numeric(6,2),
  musical_key   text,
  genres        text[] not null default '{}',
  moods         text[] not null default '{}',
  vibe          text not null default '',      -- Fred's direction for the visual
  notes         text not null default '',
  release_id    uuid references saxtrap.releases(id) on delete set null,
  release_date  date,
  cover_file_id uuid,
  claimed_by    text references saxtrap.members(id),
  claimed_at    timestamptz,
  visuals_ready_at timestamptz,
  approved_at   timestamptz,
  created_by    text not null references saxtrap.members(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);
create unique index if not exists beats_slug_live on saxtrap.beats (slug) where deleted_at is null;
create index if not exists beats_status on saxtrap.beats (status) where deleted_at is null;
create index if not exists beats_release on saxtrap.beats (release_id);

-- ---------- files (bytes live in the private Supabase Storage bucket saxtrap-portal) ----------
create table if not exists saxtrap.files (
  id            uuid primary key default gen_random_uuid(),
  owner_type    text not null check (owner_type in ('beat','release','idea','comment','brand','post')),
  owner_id      uuid,
  slot          text not null default 'other'
                check (slot in ('beat_audio','beat_tagged','stems','visual_16x9','visual_9x16','clip','cover','thumbnail','reference','brand','other')),
  kind          text not null default 'other' check (kind in ('audio','video','image','archive','doc','other')),
  name          text not null,
  mime          text not null default 'application/octet-stream',
  size_bytes    bigint not null default 0,
  storage_path  text not null unique,          -- path inside the bucket
  thumb_path    text,
  duration_s    numeric(10,3),
  width         int,
  height        int,
  aspect        text,                          -- '16:9' | '9:16' | '1:1' | ...
  peaks         jsonb,                         -- waveform peaks for audio
  version       int not null default 1,
  is_current    boolean not null default true,
  label         text not null default '',
  upload_state  text not null default 'pending' check (upload_state in ('pending','complete')),
  uploaded_by   text not null references saxtrap.members(id),
  created_at    timestamptz not null default now(),
  deleted_at    timestamptz
);
create index if not exists files_owner on saxtrap.files (owner_type, owner_id) where deleted_at is null;
create index if not exists files_slot on saxtrap.files (slot) where deleted_at is null;

-- ---------- posts (where each beat goes out, platform by platform) ----------
create table if not exists saxtrap.posts (
  id            uuid primary key default gen_random_uuid(),
  beat_id       uuid not null references saxtrap.beats(id) on delete cascade,
  platform      text not null,                 -- matches settings.platforms ids
  file_id       uuid references saxtrap.files(id) on delete set null,
  title         text not null default '',
  caption       text not null default '',
  hashtags      text not null default '',
  scheduled_for timestamptz,
  status        text not null default 'planned' check (status in ('planned','ready','scheduled','posted','skipped')),
  posted_url    text,
  posted_at     timestamptz,
  posted_by     text references saxtrap.members(id),
  created_by    text not null references saxtrap.members(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);
create index if not exists posts_beat on saxtrap.posts (beat_id) where deleted_at is null;
create index if not exists posts_when on saxtrap.posts (scheduled_for) where deleted_at is null;
create unique index if not exists posts_one_per_platform on saxtrap.posts (beat_id, platform, coalesce(file_id, '00000000-0000-0000-0000-000000000000'::uuid)) where deleted_at is null;

-- ---------- links (label socials, music platforms, stores, per-beat links) ----------
create table if not exists saxtrap.links (
  id          uuid primary key default gen_random_uuid(),
  scope       text not null default 'label' check (scope in ('label','beat','release')),
  owner_id    uuid,                            -- beat or release id when scope is not 'label'
  category    text not null default 'social' check (category in ('social','music','store','distribution','admin','other')),
  platform    text not null default '',
  label       text not null default '',
  url         text not null,
  handle      text not null default '',
  notes       text not null default '',        -- never passwords
  sort        int not null default 0,
  added_by    text not null references saxtrap.members(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create index if not exists links_scope on saxtrap.links (scope, owner_id) where deleted_at is null;

-- ---------- tasks (the work tracker) ----------
create table if not exists saxtrap.tasks (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  notes       text not null default '',
  beat_id     uuid references saxtrap.beats(id) on delete cascade,
  assignee    text references saxtrap.members(id),
  status      text not null default 'todo' check (status in ('todo','doing','done')),
  due_on      date,
  done_at     timestamptz,
  auto_key    text,                            -- set for tasks the portal creates itself, e.g. 'visuals:<beat id>'
  created_by  text not null references saxtrap.members(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create unique index if not exists tasks_auto_key on saxtrap.tasks (auto_key) where auto_key is not null and deleted_at is null;
create index if not exists tasks_open on saxtrap.tasks (assignee, status) where deleted_at is null;

-- ---------- ideas ----------
create table if not exists saxtrap.ideas (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  body        text not null default '',
  tags        text[] not null default '{}',
  status      text not null default 'new' check (status in ('new','discussing','planned','done')),
  beat_id     uuid references saxtrap.beats(id) on delete set null,
  created_by  text not null references saxtrap.members(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);

-- ---------- comments (on beats, files, posts, ideas, releases) ----------
create table if not exists saxtrap.comments (
  id          uuid primary key default gen_random_uuid(),
  target_type text not null check (target_type in ('beat','file','post','idea','release','task')),
  target_id   uuid not null,
  parent_id   uuid references saxtrap.comments(id) on delete cascade,
  body        text not null,
  created_by  text not null references saxtrap.members(id),
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create index if not exists comments_target on saxtrap.comments (target_type, target_id) where deleted_at is null;

-- ---------- activity (everything that happened, append-only) ----------
create table if not exists saxtrap.activity (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  by          text not null references saxtrap.members(id),
  type        text not null check (type in ('upload','create','update','status','comment','delete','restore','post','claim')),
  section     text not null,
  text        text not null,
  ref_type    text,
  ref_id      uuid,
  meta        jsonb not null default '{}'
);
create index if not exists activity_at on saxtrap.activity (at desc);
create index if not exists activity_ref on saxtrap.activity (ref_type, ref_id);

-- ---------- last-seen per section (for "new" badges) ----------
create table if not exists saxtrap.seen (
  member_id   text not null references saxtrap.members(id),
  section     text not null,
  at          timestamptz not null default now(),
  primary key (member_id, section)
);

-- ---------- settings (platform list, next drop, etc.) ----------
create table if not exists saxtrap.settings (
  key         text primary key,
  value       jsonb not null,
  updated_by  text references saxtrap.members(id),
  updated_at  timestamptz not null default now()
);

-- ---------- idempotency for writes sent twice by a flaky phone connection ----------
create table if not exists saxtrap.ops_seen (
  id          text primary key,
  at          timestamptz not null default now()
);

-- late foreign keys (files is created after beats/releases)
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'beats_cover_fk') then
    alter table saxtrap.beats add constraint beats_cover_fk foreign key (cover_file_id) references saxtrap.files(id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'releases_cover_fk') then
    alter table saxtrap.releases add constraint releases_cover_fk foreign key (cover_file_id) references saxtrap.files(id) on delete set null;
  end if;
end $$;

-- updated_at triggers
do $$
declare t text;
begin
  foreach t in array array['releases','beats','posts','links','tasks','ideas'] loop
    execute format('drop trigger if exists touch_%1$s on saxtrap.%1$s', t);
    execute format('create trigger touch_%1$s before update on saxtrap.%1$s for each row execute function saxtrap.touch_updated_at()', t);
  end loop;
end $$;

-- RLS on. One policy per table, for saxtrap_app only. anon / authenticated get nothing.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'saxtrap' loop
    execute format('alter table saxtrap.%I enable row level security', t);
    execute format('revoke all on saxtrap.%I from anon, authenticated', t);
    execute format('grant all on saxtrap.%I to saxtrap_app', t);
    execute format('drop policy if exists app_all on saxtrap.%I', t);
    execute format('create policy app_all on saxtrap.%I for all to saxtrap_app using (true) with check (true)', t);
  end loop;
end $$;
grant usage, select on all sequences in schema saxtrap to saxtrap_app;
grant execute on all functions in schema saxtrap to saxtrap_app;

-- ---------- seed (only facts we know; Fred fills in the rest in the portal) ----------
insert into saxtrap.members (id, name, title) values
  ('fred',   'Fred',   'Producer'),
  ('azaiah', 'Azaiah', 'Visuals')
on conflict (id) do nothing;

insert into saxtrap.settings (key, value) values
  ('platforms', '[
     {"id":"youtube","label":"YouTube","aspect":"16:9"},
     {"id":"youtube_shorts","label":"YouTube Shorts","aspect":"9:16"},
     {"id":"instagram","label":"Instagram Reels","aspect":"9:16"},
     {"id":"tiktok","label":"TikTok","aspect":"9:16"},
     {"id":"facebook","label":"Facebook Reels","aspect":"9:16"},
     {"id":"x","label":"X","aspect":"16:9"}
   ]'::jsonb)
on conflict (key) do nothing;

-- ---------- storage: one private bucket for this app (same pattern as bareroots-portal) ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('saxtrap-portal', 'saxtrap-portal', false, 5368709120)  -- private, 5 GB per file
on conflict (id) do nothing;
-- No storage policies on purpose: the browser never gets direct access. The server hands out
-- short-lived signed upload and download URLs for single objects.

commit;
