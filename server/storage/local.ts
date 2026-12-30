/**
 * Local storage adapter: files in <DATA_DIR>/files, uploaded through a real TUS server (@tus/server)
 * so the browser runs exactly the same resumable upload code as production. Downloads are served
 * from the same server with HMAC-signed, expiring URLs and range support. Never bundled for Netlify.
 */
import { FileStore } from '@tus/file-store';
import { Server } from '@tus/server';
import { createReadStream, promises as fsp } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { hmacHex, safeEqualStr } from '../auth';
import { CHUNK_SIZE, UPLOAD_TOKEN_TTL_S, type Storage } from './index';

const TUS_PATH = '/local-storage/upload/resumable';
const OBJ_PATH = '/local-storage/object/';
const BUCKET = 'local';

/** Object path -> one flat, safe file name. */
export const flat = (p: string) => p.replace(/[^A-Za-z0-9._/-]+/g, '-').replace(/\//g, '__');

export interface LocalStorage extends Storage {
  /** Handles /local-storage/* requests. Returns false when the URL is not for storage. */
  serve(req: IncomingMessage, res: ServerResponse): Promise<boolean>;
}

export async function localStorage(dir: string, secret: string): Promise<LocalStorage> {
  await fsp.mkdir(dir, { recursive: true });
  const file = (p: string) => path.join(dir, flat(p));
  const sign = (what: string, id: string, exp: number) => hmacHex(secret, `${what}:${id}:${exp}`);
  const check = async (what: string, id: string, token: string | null) => {
    const [exp, sig] = String(token || '').split('.');
    return Number(exp) > Date.now() && safeEqualStr(sig || '', await sign(what, id, Number(exp)));
  };

  const tus = new Server({
    path: TUS_PATH,
    datastore: new FileStore({ directory: dir }),
    relativeLocation: true,
    allowedHeaders: ['x-signature', 'x-upsert'],
    maxSize: 5 * 1024 * 1024 * 1024,
    namingFunction: (_req, metadata) => flat(String(metadata?.objectName || '')),
    // Same rule as Supabase: nothing is accepted without the signed token for that exact object.
    onIncomingRequest: async (req, uploadId) => {
      if (req.method === 'OPTIONS') return;
      if (!(await check('up', uploadId, req.headers.get('x-signature')))) throw { status_code: 403, body: 'Invalid or expired upload signature\n' };
    },
  });

  return {
    kind: 'local',
    async createUpload(p, mime) {
      const exp = Date.now() + UPLOAD_TOKEN_TTL_S * 1000;
      return {
        endpoint: TUS_PATH,
        headers: { 'x-signature': `${exp}.${await sign('up', flat(p), exp)}`, 'x-upsert': 'true' },
        metadata: { bucketName: BUCKET, objectName: p, contentType: mime || 'application/octet-stream', cacheControl: '3600' },
        chunkSize: CHUNK_SIZE,
      };
    },
    async confirm(p) {
      const st = await fsp.stat(file(p)).catch(() => null);
      if (!st) return null;
      // a TUS upload still in flight has a sidecar whose size is larger than the bytes on disk
      const info = await fsp.readFile(file(p) + '.json', 'utf8').then((t) => JSON.parse(t)).catch(() => null);
      if (info && Number(info.size) > st.size) return null;
      return st.size;
    },
    async put(p, bytes) { await fsp.writeFile(file(p), bytes); },
    async signDownload(p, { expiresIn, downloadName }) {
      const exp = Date.now() + expiresIn * 1000;
      const q = new URLSearchParams({ exp: String(exp), sig: await sign('dl', flat(p), exp) });
      if (downloadName) q.set('download', downloadName);
      return `${OBJ_PATH}${encodeURIComponent(flat(p))}?${q}`;
    },
    async remove(paths) {
      for (const p of paths) { await fsp.rm(file(p), { force: true }); await fsp.rm(file(p) + '.json', { force: true }); }
    },
    async serve(req, res) {
      const url = new URL(req.url || '/', 'http://local');
      if (url.pathname.startsWith(TUS_PATH)) { await tus.handle(req, res); return true; }
      if (!url.pathname.startsWith(OBJ_PATH)) return false;
      const id = decodeURIComponent(url.pathname.slice(OBJ_PATH.length));
      if (id !== flat(id) || id.includes('..') || !(await check('dl', id, `${url.searchParams.get('exp')}.${url.searchParams.get('sig')}`))) { res.writeHead(403).end('Link expired'); return true; }
      const fp = path.join(dir, id);
      const st = await fsp.stat(fp).catch(() => null);
      if (!st) { res.writeHead(404).end('Not found'); return true; }
      const info = await fsp.readFile(fp + '.json', 'utf8').then((t) => JSON.parse(t)).catch(() => null);
      const headers: Record<string, string | number> = {
        'content-type': info?.metadata?.contentType || (id.endsWith('.jpg') ? 'image/jpeg' : 'application/octet-stream'),
        'accept-ranges': 'bytes', 'cache-control': 'private, max-age=3600', 'x-robots-tag': 'noindex, nofollow',
      };
      const dl = url.searchParams.get('download');
      if (dl) headers['content-disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(dl)}`;
      const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
      let start = 0, end = st.size - 1, status = 200;
      if (m && (m[1] || m[2])) {
        if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])); } else start = Math.max(0, st.size - Number(m[2]));
        if (start > end || start >= st.size) { res.writeHead(416, { 'content-range': `bytes */${st.size}` }).end(); return true; }
        status = 206; headers['content-range'] = `bytes ${start}-${end}/${st.size}`;
      }
      headers['content-length'] = end - start + 1;
      res.writeHead(status, headers);
      if (req.method === 'HEAD' || st.size === 0) { res.end(); return true; }
      createReadStream(fp, { start, end }).on('error', () => res.destroy()).pipe(res);
      return true;
    },
  };
}
