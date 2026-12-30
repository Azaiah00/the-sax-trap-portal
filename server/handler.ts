/**
 * The whole API as one framework-free function: (Request) => Response.
 * Used by the Netlify Function (netlify/functions/api.mts) and the local server (server/local.ts).
 * The database and storage adapters are passed in, so this file never imports a driver.
 */
import { ACCEPT, BEAT_SLOTS, MAX_FILE_BYTES, NAMES, slotLabel } from '../shared/brand';
import { kindOf, safeName } from '../shared/pipeline';
import type { Op, Role, Slot } from '../shared/types';
import { roleForPin, signToken, verifyToken } from './auth';
import { lockedMinutes, logActivity, opAlreadySeen, recordAttempt } from './db/activity';
import { completeFile, createPending, dropStalePending, getFile, setMeta, toClient } from './db/files';
import { HttpError, str, uuid, type Db } from './db/index';
import { buildState } from './db/state';
import { listTrash, purgeExpired, syncCover } from './db/trash';
import { envProblem, type Env } from './env';
import { applyOp, seen, type OpCtx } from './ops';
import { onVisualUploaded } from './pipeline';
import { DOWNLOAD_TTL_S, objectPath, THUMB_TTL_S, thumbPath, type Storage } from './storage/index';

export interface Deps { db: Db; storage: Storage; env: Env }

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' } });
const err = (status: number, error: string, code?: string) => json({ error, code }, status);

const OWNER_TABLE: Record<string, string> = { beat: 'beats', release: 'releases', idea: 'ideas' };
const ALLOWED_EXT = new Set(Object.values(ACCEPT).flat());

export function createHandler(deps: Deps | (() => Promise<Deps>)) {
  let ready: Promise<Deps> | null = null;
  const get = () => (ready ||= typeof deps === 'function' ? deps() : Promise.resolve(deps)).catch((e) => { ready = null; throw e; });

  // signed thumbnail URLs are reused for most of their life so the browser can cache the images
  const thumbCache = new Map<string, { url: string; until: number }>();
  let lastSweep = 0;

  return async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const route = url.pathname.replace(/^\/\.netlify\/functions\/api/, '').replace(/^\/api/, '').replace(/\/+$/, '') || '/';
    try {
      const { db, storage, env } = await get();
      const problem = envProblem(env);
      if (problem) return err(500, `The portal is not configured yet. ${problem}`, 'config');
      if (route === '/health') return json({ ok: true, db: db.kind, storage: storage.kind });

      const removeLater = async (paths: string[]) => { if (paths.length) await storage.remove(paths).catch((e) => console.error('[storage] remove failed', e?.message)); };
      const thumbUrl = async (path: string) => {
        const hit = thumbCache.get(path);
        if (hit && hit.until > Date.now()) return hit.url;
        try {
          const u = await storage.signDownload(path, { expiresIn: THUMB_TTL_S });
          thumbCache.set(path, { url: u, until: Date.now() + (THUMB_TTL_S - 600) * 1000 });
          return u;
        } catch { return undefined; }
      };

      // ---------- sign in ----------
      if (route === '/auth' && req.method === 'POST') {
        const ip = (req.headers.get('x-nf-client-connection-ip') || req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local').replace(/[^A-Za-z0-9:._-]/g, '_').slice(0, 60);
        const locked = await lockedMinutes(db, ip);
        if (locked) return err(429, `Too many tries. Wait ${locked} minute${locked > 1 ? 's' : ''} and try again.`, 'locked');
        const body = await req.json().catch(() => ({}));
        const role = roleForPin(String(body?.pin ?? '').trim(), env.FRED_PIN, env.AZAIAH_PIN);
        await recordAttempt(db, ip, !role);
        if (!role) return err(401, 'That PIN did not work.', 'bad_pin');
        const { token, exp } = await signToken(role, env.AUTH_SECRET);
        return json({ token, role, exp });
      }

      // ---------- everything else needs a token ----------
      const v = await verifyToken(req.headers.get('authorization')?.replace(/^Bearer\s+/i, ''), env.AUTH_SECRET);
      if (!v.ok) return err(401, v.reason === 'expired' ? 'Please enter your PIN again.' : 'Please enter your PIN.', v.reason === 'expired' ? 'expired' : 'auth');
      const by: Role = v.role;

      if (route === '/state' && req.method === 'GET') {
        if (Date.now() - lastSweep > 6 * 3600 * 1000) {
          lastSweep = Date.now();
          // housekeeping, opportunistic: 30-day Trash purge and uploads that never finished
          db.tx(async (q) => [...(await purgeExpired(q)).paths, ...await dropStalePending(q)]).then(removeLater).catch((e) => console.error('[sweep]', e?.message));
        }
        return json(await buildState(db, by, { thumbUrl, warnBytes: env.STORAGE_WARN_GB * 1024 ** 3, driver: storage.kind }));
      }
      if (route === '/trash' && req.method === 'GET') return json({ items: await listTrash(db) });

      if (route === '/seen' && req.method === 'POST') {
        const b = await req.json().catch(() => ({}));
        await seen(db, by, b?.section);
        return json({ ok: true });
      }

      // ---------- writes ----------
      if (route === '/op' && req.method === 'POST') {
        const b = await req.json().catch(() => null);
        const op = b?.op as Op | undefined;
        if (!op || typeof op.id !== 'string' || op.id.length < 8 || op.id.length > 80 || typeof op.type !== 'string') return err(400, 'No operation.');
        const ctx: OpCtx = { q: db, by, remove: [] };
        const out = await db.tx(async (q) => {
          if (await opAlreadySeen(q, op.id)) return { duplicate: true, result: null };
          return { duplicate: false, result: await applyOp({ ...ctx, q }, op) };
        });
        await removeLater(ctx.remove);
        return json({ ok: true, ...out });
      }

      // ---------- files ----------
      if (route === '/files' && req.method === 'POST') {
        const b = await req.json().catch(() => ({}));
        const id = uuid(b.id);
        const existing = await getFile(db, id, { anyState: true }).catch(() => null);
        if (existing) {
          // same file asking again: a fresh 2-hour token for the same object, so a long upload can continue
          if (existing.upload_state !== 'pending') return json({ file: toClient(existing), upload: null });
          return json({ file: toClient(existing), upload: await storage.createUpload(existing.storage_path, existing.mime) });
        }
        const owner_type = String(b.owner_type);
        if (!(owner_type in OWNER_TABLE) && owner_type !== 'brand') return err(400, 'Bad owner.');
        const owner_id = owner_type === 'brand' ? null : uuid(b.owner_id, 'owner');
        const slot = String(b.slot) as Slot;
        if (!(owner_type === 'beat' ? BEAT_SLOTS : ['cover', 'reference', 'other', 'brand']).includes(slot)) return err(400, 'Bad slot.');
        const size = Number(b.size);
        if (!(size > 0)) return err(400, 'That file is empty.');
        if (size > MAX_FILE_BYTES) return err(413, 'Files can be up to 5 GB each.', 'too_big');
        const name = safeName(str(b.name, 300));
        const ext = name.split('.').pop() || '';
        if (!ALLOWED_EXT.has(ext)) return err(415, `.${ext} files are not accepted here. Use audio, video, an image or a zip.`, 'type');
        if (owner_id) {
          const o = await db.query(`select 1 from saxtrap.${OWNER_TABLE[owner_type]} where id = $1::text::uuid and deleted_at is null`, [owner_id]);
          if (!o.length) return err(404, 'That is not here any more.');
        }
        const mime = str(b.mime, 120).replace(/[^\w.+/-]/g, '') || 'application/octet-stream';
        const storage_path = objectPath(owner_type, owner_id, slot, id, name);
        await createPending(db, { id, owner_type, owner_id, slot, kind: kindOf(name, mime), name: str(b.name, 300).split(/[\\/]/).pop()!.trim() || name, mime, size_bytes: size, storage_path }, by);
        const file = await getFile(db, id, { anyState: true });
        return json({ file: toClient(file), upload: await storage.createUpload(storage_path, mime) });
      }

      const fm = /^\/files\/([0-9a-f-]{36})\/(complete|url)$/.exec(route);
      if (fm && fm[2] === 'complete' && req.method === 'POST') {
        const id = uuid(fm[1]);
        const b = await req.json().catch(() => ({}));
        const opId = str(b.opId, 80);
        if (opId.length < 8) return err(400, 'No operation id.');
        const pending = await getFile(db, id, { anyState: true });
        if (pending.upload_state === 'complete') return json({ ok: true, file: toClient(pending), duplicate: true });
        const stored = await storage.confirm(pending.storage_path);
        if (stored === null) return err(409, 'The upload has not finished yet.', 'not_uploaded');
        if (stored !== pending.size_bytes) return err(409, `The upload is incomplete (${stored} of ${pending.size_bytes} bytes).`, 'size_mismatch');
        // optional media details made in the browser: poster or waveform thumbnail, duration, size, peaks
        const m = b.meta || {};
        let thumb: string | null = null;
        if (typeof m.thumb === 'string' && m.thumb.length < 600_000) {
          try { await storage.put(thumbPath(id), Uint8Array.from(atob(m.thumb), (c) => c.charCodeAt(0)), 'image/jpeg'); thumb = thumbPath(id); } catch (e: any) { console.error('[storage] thumbnail failed', e?.message); }
        }
        const num = (x: unknown) => (Number.isFinite(Number(x)) && x !== null && x !== '' ? Number(x) : null);
        const peaks = Array.isArray(m.peaks) ? m.peaks.slice(0, 400).map((p: unknown) => Math.max(0, Math.min(1, Number(p) || 0))) : null;
        await db.tx(async (q) => {
          if (await opAlreadySeen(q, opId)) return;
          const f = await getFile(q, id, { anyState: true, lock: true });
          if (f.upload_state === 'complete') return;
          const version = await completeFile(q, f, stored);
          await setMeta(q, id, { duration_s: num(m.duration_s), width: num(m.width) && Math.round(num(m.width)!), height: num(m.height) && Math.round(num(m.height)!), aspect: m.aspect ? str(m.aspect, 12) : null, peaks, thumb_path: thumb });
          if (f.slot === 'cover') await syncCover(q, f.owner_type, f.owner_id);
          let where = '';
          if (f.owner_type === 'beat' && f.owner_id) {
            const t = await q.query<{ title: string }>(`select title from saxtrap.beats where id = $1::text::uuid`, [f.owner_id]);
            where = t[0] ? ` for ${t[0].title}` : '';
          }
          await logActivity(q, by, 'upload', f.owner_type === 'beat' ? 'beats' : f.owner_type === 'release' ? 'releases' : f.owner_type === 'idea' ? 'ideas' : 'brand',
            `uploaded ${slotLabel(f.slot).toLowerCase()}${version > 1 ? ` v${version}` : ''}${where}: ${f.name}`, 'file', id, { slot: f.slot, version, owner_id: f.owner_id });
          if (f.owner_type === 'beat' && f.owner_id && (f.slot === 'visual_16x9' || f.slot === 'visual_9x16')) await onVisualUploaded(q, f.owner_id, by);
        });
        return json({ ok: true, file: toClient(await getFile(db, id)) });
      }
      if (fm && fm[2] === 'url' && req.method === 'GET') {
        const f = await getFile(db, uuid(fm[1]));
        const download = url.searchParams.get('download') === '1';
        return json({ url: await storage.signDownload(f.storage_path, { expiresIn: DOWNLOAD_TTL_S, downloadName: download ? f.name : undefined }), expiresAt: Date.now() + DOWNLOAD_TTL_S * 1000 });
      }

      return err(404, 'Not found.');
    } catch (e: any) {
      if (e instanceof HttpError) return err(e.status, e.message, e.code);
      if (e?.code === '23505') return err(409, 'That already exists.', 'conflict');
      if (e?.code === '23503') return err(409, 'That refers to something that is not here any more.', 'conflict');
      console.error('[api]', route, e?.message || e);
      return err(500, 'Something went wrong on our side. Please try again.', 'server');
    }
  };
}

export const whoIs = (r: Role) => NAMES[r];
