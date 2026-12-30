/**
 * `npm run local`: serves the built app (dist/) and the same API as Netlify on one port.
 *   DATABASE_URL set                         -> Supabase Postgres, otherwise PGlite in <DATA_DIR>/pg
 *   SUPABASE_URL + SUPABASE_SECRET_KEY set   -> Supabase Storage, otherwise <DATA_DIR>/files
 * Reads .env.local if it exists. Logs which drivers are active, never the values.
 */
import { existsSync, readFileSync, promises as fsp } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { readEnv } from './env';
import { createHandler } from './handler';
import type { Db } from './db/index';
import type { LocalStorage } from './storage/local';
import type { Storage } from './storage/index';

if (existsSync('.env.local') && !process.env.NO_ENV_FILE) {
  for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith('#') && m[2] !== '' && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

const PORT = Number(process.env.PORT || 8787);
const DATA = path.resolve(process.cwd(), process.env.DATA_DIR || '.data');
const DIST = path.resolve(process.cwd(), 'dist');
const env = readEnv(true);

let db: Db;
if (process.env.DATABASE_URL) db = (await import('./db/postgres')).postgresDb(process.env.DATABASE_URL);
else db = await (await import('./db/pglite')).pgliteDb(path.join(DATA, 'pg'));

let storage: Storage; let local: LocalStorage | null = null;
if (process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY) {
  storage = (await import('./storage/supabase')).supabaseStorage(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, process.env.STORAGE_BUCKET || 'saxtrap-portal');
} else {
  storage = local = await (await import('./storage/local')).localStorage(path.join(DATA, 'files'), env.AUTH_SECRET);
}

const handle = createHandler({ db, storage, env });

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain', '.ico': 'image/x-icon',
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host}`);
    if (local && url.pathname.startsWith('/local-storage/')) { if (await local.serve(req, res)) return; }
    if (url.pathname.startsWith('/api/')) {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
      const r = await handle(new Request(url, { method: req.method, headers, body: req.method === 'GET' || req.method === 'HEAD' || !chunks.length ? undefined : Buffer.concat(chunks) }));
      res.writeHead(r.status, Object.fromEntries(r.headers.entries()));
      res.end(Buffer.from(await r.arrayBuffer()));
      return;
    }
    let file = path.join(DIST, decodeURIComponent(url.pathname));
    if (!file.startsWith(DIST)) { res.writeHead(403).end(); return; }
    let stat = await fsp.stat(file).catch(() => null);
    if (!stat || stat.isDirectory()) { file = path.join(DIST, 'index.html'); stat = await fsp.stat(file).catch(() => null); }
    if (!stat) { res.writeHead(404).end('Build first: npm run build'); return; }
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] || 'application/octet-stream',
      'x-robots-tag': 'noindex, nofollow, noarchive',
      'x-content-type-options': 'nosniff',
      'cache-control': file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(await fsp.readFile(file));
  } catch (e) {
    console.error(e);
    if (!res.headersSent) res.writeHead(500);
    res.end('error');
  }
});

server.listen(PORT, () => {
  console.log(`\n  The Sax Trap Portal  ->  http://localhost:${PORT}`);
  console.log(`  Database: ${db.kind === 'postgres' ? 'Supabase Postgres' : 'PGlite in ' + path.relative(process.cwd(), path.join(DATA, 'pg'))}`);
  console.log(`  Files:    ${storage.kind === 'supabase' ? 'Supabase Storage' : 'local folder ' + path.relative(process.cwd(), path.join(DATA, 'files'))}`);
  if (env.usingDefaultPins) console.log('  No PINs in .env.local: using the local defaults, Fred = 1111 and Azaiah = 2222.');
  console.log('');
});
