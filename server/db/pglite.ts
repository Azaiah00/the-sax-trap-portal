/**
 * Local adapter: Postgres in-process (PGlite), data in <DATA_DIR>/pg. Never bundled for Netlify:
 * only server/local.ts and the tests import this file.
 * On boot it creates the stub roles and the stub storage.buckets table that Supabase provides in
 * production, then applies every file in supabase/migrations in order. The migrations are idempotent.
 */
import { PGlite } from '@electric-sql/pglite';
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { normRows, type Db, type Q } from './index';

const STUBS = `
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
create schema if not exists storage;
create table if not exists storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint);
`;

export async function pgliteDb(dataDir?: string, migrationsDir = path.resolve(process.cwd(), 'supabase/migrations')): Promise<Db> {
  if (dataDir) await fsp.mkdir(dataDir, { recursive: true });
  const pg = dataDir ? new PGlite(dataDir) : new PGlite();
  await pg.exec(STUBS);
  const files = (await fsp.readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) await pg.exec(await fsp.readFile(path.join(migrationsDir, f), 'utf8'));
  const wrap = (c: { query: (t: string, p?: any[]) => Promise<{ rows: any[] }> }): Q => ({
    query: async (text, params = []) => normRows((await c.query(text, params as any[])).rows),
  });
  // PGlite is a single connection: run transactions one after another.
  let chain: Promise<unknown> = Promise.resolve();
  return {
    kind: 'pglite',
    ...wrap(pg),
    tx: (fn) => {
      const run = chain.then(() => pg.transaction((t) => fn(wrap(t as any)))) as Promise<any>;
      chain = run.catch(() => {});
      return run;
    },
    close: () => pg.close(),
  };
}
