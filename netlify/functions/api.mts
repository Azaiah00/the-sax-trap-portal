// Single router function. netlify.toml rewrites /api/* here.
// Production only: Supabase Postgres (as saxtrap_app, through DATABASE_URL) and Supabase Storage.
import { postgresDb } from '../../server/db/postgres';
import { readEnv } from '../../server/env';
import { createHandler } from '../../server/handler';
import { supabaseStorage } from '../../server/storage/supabase';

const handle = createHandler(async () => {
  const e = process.env;
  if (!e.DATABASE_URL || !e.SUPABASE_URL || !e.SUPABASE_SECRET_KEY) throw new Error('DATABASE_URL, SUPABASE_URL and SUPABASE_SECRET_KEY must be set.');
  return {
    db: postgresDb(e.DATABASE_URL),
    storage: supabaseStorage(e.SUPABASE_URL, e.SUPABASE_SECRET_KEY, e.STORAGE_BUCKET || 'saxtrap-portal'),
    env: readEnv(false),
  };
});

export default async (req: Request) => handle(req);
