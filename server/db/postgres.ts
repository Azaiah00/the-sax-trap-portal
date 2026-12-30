/** Production adapter: Supabase Postgres as the saxtrap_app role, through the transaction pooler. */
import postgres from 'postgres';
import { normRows, type Db, type Q } from './index';

export function postgresDb(url: string): Db {
  // Transaction pooler (port 6543): no prepared statements, one connection per function instance.
  const sql = postgres(url, { prepare: false, max: 1, idle_timeout: 20, ssl: 'require', connect_timeout: 15, onnotice: () => {} });
  const wrap = (s: any): Q => ({ query: async (text, params = []) => normRows(await s.unsafe(text, params as any[])) });
  return {
    kind: 'postgres',
    ...wrap(sql),
    tx: (fn) => sql.begin((t) => fn(wrap(t))) as Promise<any>,
    close: () => sql.end({ timeout: 5 }),
  };
}
