import { randomUUID } from 'node:crypto';
import { pgliteDb } from '../server/db/pglite';
import { readEnv } from '../server/env';
import { createHandler } from '../server/handler';
import { CHUNK_SIZE, type Storage } from '../server/storage/index';
import type { Role, State } from '../shared/types';

/** In-memory storage: records what the server asks for, so tests can assert on paths and removals. */
export function memStorage() {
  const objects = new Map<string, number>();
  const removed: string[] = [];
  const signed: { path: string; expiresIn: number; downloadName?: string }[] = [];
  const s: Storage = {
    kind: 'local',
    async createUpload(path, mime) { return { endpoint: '/tus', headers: { 'x-signature': 'sig-' + path }, metadata: { bucketName: 'test', objectName: path, contentType: mime, cacheControl: '3600' }, chunkSize: CHUNK_SIZE }; },
    async confirm(path) { return objects.has(path) ? objects.get(path)! : null; },
    async put(path, bytes) { objects.set(path, bytes.length); },
    async signDownload(path, o) { signed.push({ path, ...o }); return `https://files.test/${encodeURIComponent(path)}?exp=${o.expiresIn}`; },
    async remove(paths) { for (const p of paths) { objects.delete(p); removed.push(p); } },
  };
  return { storage: s, objects, removed, signed };
}

export async function makeApp() {
  const db = await pgliteDb();
  const mem = memStorage();
  const env = { ...readEnv(true), FRED_PIN: '1111', AZAIAH_PIN: '2222', AUTH_SECRET: 'unit-test-secret-unit-test-secret' };
  const handle = createHandler({ db, storage: mem.storage, env });
  const call = async (method: string, path: string, token?: string, body?: unknown, headers: Record<string, string> = {}) => {
    const r = await handle(new Request('http://test/api' + path, {
      method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body),
    }));
    return { status: r.status, data: await r.json() as any };
  };
  const login = async (role: Role) => (await call('POST', '/auth', undefined, { pin: role === 'fred' ? '1111' : '2222' })).data.token as string;
  const op = (token: string, type: string, args: Record<string, unknown>, id: string = randomUUID()) => call('POST', '/op', token, { op: { id, type, args } });
  const state = async (token: string) => (await call('GET', '/state', token)).data as State;
  /** Create a file row, pretend the browser uploaded the bytes, and complete it. */
  const upload = async (token: string, owner_id: string, slot: string, name: string, size = 1000, meta: Record<string, unknown> = {}) => {
    const id = randomUUID();
    const c = await call('POST', '/files', token, { id, owner_type: 'beat', owner_id, slot, name, size, mime: 'application/octet-stream' });
    if (c.status !== 200) return { id, create: c, complete: c };
    mem.objects.set(c.data.upload.metadata.objectName, size);
    const done = await call('POST', `/files/${id}/complete`, token, { opId: randomUUID(), meta });
    return { id, create: c, complete: done, path: c.data.upload.metadata.objectName as string };
  };
  return { db, env, handle, call, login, op, state, upload, ...mem };
}
export const id = () => randomUUID();
