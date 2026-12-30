/** Proof that the Supabase secret key is used for Storage on the one bucket only. */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => { const p = path.join(dir, f); return statSync(p).isDirectory() ? walk(p) : /\.(ts|mts|tsx)$/.test(f) ? [p] : []; });
}
const rel = (p: string) => p.split(path.sep).join('/');
const serverFiles = [...walk('server'), ...walk('netlify')];
const ADAPTER = 'server/storage/supabase.ts';
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

describe('the Supabase secret key is locked to Storage on one bucket', () => {
  test('only the storage adapter imports supabase-js or creates a client', () => {
    for (const f of serverFiles) {
      const src = strip(readFileSync(f, 'utf8'));
      if (rel(f) === ADAPTER) continue;
      expect(src, f).not.toMatch(/@supabase\/supabase-js/);
      expect(src, f).not.toMatch(/createClient\s*\(/);
    }
  });
  test('the secret key is read only where the adapter is built, and never logged or returned', () => {
    const readers = serverFiles.filter((f) => /SUPABASE_SECRET_KEY/.test(strip(readFileSync(f, 'utf8')))).map(rel).sort();
    expect(readers).toEqual(['netlify/functions/api.mts', 'server/local.ts']);
    for (const f of serverFiles) {
      const src = strip(readFileSync(f, 'utf8'));
      expect(src, f).not.toMatch(/console\.\w+\([^)]*(SECRET|DATABASE_URL|_PIN)/);
      expect(src, f).not.toMatch(/json\([^)]*(SUPABASE_SECRET_KEY|DATABASE_URL)/);
    }
  });
  test('the adapter makes no table, rpc, schema, auth-admin or other-bucket call', () => {
    const src = strip(readFileSync(ADAPTER, 'utf8'));
    expect(src.match(/createClient\s*\(/g)?.length).toBe(1);
    // every .from( is client.storage.from(bucketName): the one bucket passed in from STORAGE_BUCKET
    const froms = src.match(/[\w.()]*\.from\s*\([^)]*\)/g) || [];
    expect(froms.length).toBeGreaterThan(0);
    for (const f of froms) expect(f).toBe('client.storage.from(bucketName)');
    expect(src).not.toMatch(/client\.from\s*\(/);
    expect(src).not.toMatch(/\.rpc\s*\(/);
    expect(src).not.toMatch(/\.schema\s*\(/);
    expect(src).not.toMatch(/client\.auth\b/);
    expect(src).not.toMatch(/\.(listBuckets|createBucket|deleteBucket|emptyBucket|updateBucket|getBucket)\s*\(/);
    // the client never leaves the adapter
    expect(src).not.toMatch(/return\s+client\b/);
    expect(src).not.toMatch(/export\s+(const|let|var)\s+client\b/);
  });
  test('the bucket name comes from STORAGE_BUCKET and the default is the portal bucket', () => {
    for (const f of ['netlify/functions/api.mts', 'server/local.ts']) {
      expect(readFileSync(f, 'utf8')).toMatch(/process\.env\.STORAGE_BUCKET \|\| 'saxtrap-portal'|e\.STORAGE_BUCKET \|\| 'saxtrap-portal'/);
    }
  });
  test('all database work goes through the saxtrap schema', () => {
    for (const f of walk('server')) {
      const src = strip(readFileSync(f, 'utf8'));
      const tables = src.match(/\b(from|into|update|join|table)\s+(public|auth|storage|bng|finance)\.\w+/gi) || [];
      if (rel(f) === 'server/db/pglite.ts') continue; // local stub of storage.buckets for the migration
      expect(tables, f).toEqual([]);
    }
  });
  test('no client code or VITE_ variable can carry a secret', () => {
    for (const f of [...walk('src'), ...walk('shared')]) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/DATABASE_URL|SUPABASE_SECRET|AUTH_SECRET|FRED_PIN|AZAIAH_PIN|@supabase\/supabase-js|from 'postgres'/);
    }
    expect(readFileSync('.env.example', 'utf8')).not.toMatch(/^VITE_/m);
  });
});
