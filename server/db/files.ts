import { isSingleSlot } from '../../shared/brand';
import type { FileRec, Role, Slot } from '../../shared/types';
import { HttpError, insertRow, type Q } from './index';

export interface FileRow extends Omit<FileRec, 'has_thumb' | 'thumb_url'> { storage_path: string; thumb_path: string | null }

export const FILE_COLS = `id, owner_type, owner_id, slot, kind, name, mime, size_bytes, storage_path, thumb_path, duration_s::float8 as duration_s,
  width, height, aspect, peaks, version, is_current, label, upload_state, uploaded_by, created_at, deleted_at`;

/** The row as the browser sees it: no storage paths. */
export function toClient(f: FileRow, thumb_url?: string): FileRec {
  const { storage_path: _s, thumb_path, ...rest } = f;
  return { ...rest, has_thumb: !!thumb_path, thumb_url };
}

export const listFiles = (q: Q) => q.query<FileRow>(`select ${FILE_COLS} from saxtrap.files where deleted_at is null and upload_state = 'complete' order by created_at desc`);

export async function getFile(q: Q, id: string, opts: { anyState?: boolean; deleted?: boolean; lock?: boolean } = {}): Promise<FileRow> {
  const r = await q.query<FileRow>(`select ${FILE_COLS} from saxtrap.files where id = $1::text::uuid${opts.lock ? ' for update' : ''}`, [id]);
  const f = r[0];
  if (!f || (!opts.deleted && f.deleted_at) || (!opts.anyState && f.upload_state !== 'complete')) throw new HttpError(404, 'That file is not here any more.');
  return f;
}

export async function createPending(q: Q, v: { id: string; owner_type: string; owner_id: string | null; slot: Slot; kind: string; name: string; mime: string; size_bytes: number; storage_path: string }, by: Role) {
  await insertRow(q, 'files', { ...v, uploaded_by: by, upload_state: 'pending', is_current: false }, {
    id: 'uuid', owner_type: 'text', owner_id: 'uuid', slot: 'text', kind: 'text', name: 'text', mime: 'text', size_bytes: 'num',
    storage_path: 'text', uploaded_by: 'text', upload_state: 'text', is_current: 'bool',
  });
}

/** In a single-file slot the newest complete, live file is the current one. Others stay as old versions. */
export async function recomputeCurrent(q: Q, owner_type: string, owner_id: string | null, slot: Slot) {
  if (!isSingleSlot(slot) || !owner_id) return;
  await q.query(
    `update saxtrap.files f set is_current = (f.id = (
        select id from saxtrap.files where owner_type = $1::text and owner_id = $2::text::uuid and slot = $3::text
          and upload_state = 'complete' and deleted_at is null order by version desc, created_at desc limit 1))
     where f.owner_type = $1::text and f.owner_id = $2::text::uuid and f.slot = $3::text and f.upload_state = 'complete'`,
    [owner_type, owner_id, slot]);
}

/** Mark an upload complete. A new file in a single-file slot becomes version n+1 and the current one. */
export async function completeFile(q: Q, f: FileRow, size_bytes: number): Promise<number> {
  let version = 1;
  if (isSingleSlot(f.slot) && f.owner_id) {
    const r = await q.query<{ v: number }>(
      `select coalesce(max(version), 0)::int as v from saxtrap.files where owner_type = $1::text and owner_id = $2::text::uuid and slot = $3::text and upload_state = 'complete' and id <> $4::text::uuid`,
      [f.owner_type, f.owner_id, f.slot, f.id]);
    version = (r[0]?.v || 0) + 1;
  }
  await q.query(`update saxtrap.files set upload_state = 'complete', version = $2::int, is_current = true, size_bytes = $3::float8::bigint, created_at = now() where id = $1::text::uuid`, [f.id, version, size_bytes]);
  await recomputeCurrent(q, f.owner_type, f.owner_id, f.slot);
  return version;
}

export async function setMeta(q: Q, id: string, m: { duration_s?: number | null; width?: number | null; height?: number | null; aspect?: string | null; peaks?: number[] | null; thumb_path?: string | null }) {
  await q.query(
    `update saxtrap.files set
       duration_s = coalesce($2::float8, duration_s), width = coalesce($3::int, width), height = coalesce($4::int, height),
       aspect = coalesce($5::text, aspect), peaks = coalesce($6::text::jsonb, peaks), thumb_path = coalesce($7::text, thumb_path)
     where id = $1::text::uuid`,
    [id, m.duration_s ?? null, m.width ?? null, m.height ?? null, m.aspect ?? null, m.peaks ? JSON.stringify(m.peaks) : null, m.thumb_path ?? null]);
}

export async function updateFile(q: Q, id: string, patch: { label?: string; name?: string }) {
  await q.query(`update saxtrap.files set label = coalesce($2::text, label), name = coalesce($3::text, name) where id = $1::text::uuid`, [id, patch.label ?? null, patch.name ?? null]);
}

/** The current 16:9 and 9:16 visuals on a beat, and who delivered the newest one. */
export async function currentVisuals(q: Q, beatId: string) {
  const rows = await q.query<{ id: string; slot: Slot; uploaded_by: Role; created_at: number }>(
    `select id, slot, uploaded_by, created_at from saxtrap.files where owner_type = 'beat' and owner_id = $1::text::uuid and slot in ('visual_16x9','visual_9x16')
       and is_current and upload_state = 'complete' and deleted_at is null order by created_at desc`, [beatId]);
  return {
    v16x9: rows.find((r) => r.slot === 'visual_16x9')?.id ?? null,
    v9x16: rows.find((r) => r.slot === 'visual_9x16')?.id ?? null,
    lastBy: rows[0]?.uploaded_by ?? null,
  };
}

/** Pending rows older than a day never finished: drop them and return their paths so the objects go too. */
export async function dropStalePending(q: Q): Promise<string[]> {
  const rows = await q.query<{ storage_path: string }>(`delete from saxtrap.files where upload_state = 'pending' and created_at < now() - interval '24 hours' returning storage_path`);
  return rows.map((r) => r.storage_path);
}

/** Bytes The Sax Trap holds in storage: every complete file, old versions and Trash included. */
export async function storageBytes(q: Q): Promise<number> {
  const r = await q.query<{ n: number }>(`select coalesce(sum(size_bytes), 0)::float8 as n from saxtrap.files where upload_state = 'complete'`);
  return Number(r[0]?.n || 0);
}
