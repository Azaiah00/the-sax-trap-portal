import type { Role, Slot, TrashItem, TrashKind } from '../../shared/types';
import { freeSlug } from './beats';
import { recomputeCurrent } from './files';
import { HttpError, type Q } from './index';

const T: Record<TrashKind, { table: string; title: string; detail: string; where?: string }> = {
  beat: { table: 'beats', title: 't.title', detail: `'Beat'` },
  file: { table: 'files', title: 't.name', detail: `'File, ' || replace(t.slot, '_', ' ')`, where: `t.upload_state = 'complete'` },
  link: { table: 'links', title: `coalesce(nullif(t.label, ''), nullif(t.platform, ''), t.url)`, detail: `'Link'` },
  task: { table: 'tasks', title: 't.title', detail: `'Task'` },
  idea: { table: 'ideas', title: 't.title', detail: `'Idea'` },
  post: { table: 'posts', title: `t.platform || ' post'`, detail: `'Post for ' || coalesce((select b.title from saxtrap.beats b where b.id = t.beat_id), 'a beat')` },
  release: { table: 'releases', title: 't.title', detail: `'Release'` },
  comment: { table: 'comments', title: 'left(t.body, 80)', detail: `'Comment'` },
};
export const TRASH_KINDS = Object.keys(T) as TrashKind[];
export const isTrashKind = (k: unknown): k is TrashKind => typeof k === 'string' && k in T;

export async function listTrash(q: Q): Promise<TrashItem[]> {
  const out: TrashItem[] = [];
  for (const kind of TRASH_KINDS) {
    const t = T[kind];
    const size = kind === 'file' ? 't.size_bytes::float8' : 'null::float8';
    const rows = await q.query<TrashItem>(
      `select '${kind}' as kind, t.id, ${t.title} as title, ${t.detail} as detail, t.deleted_at, ${size} as size_bytes
       from saxtrap.${t.table} t where t.deleted_at is not null${t.where ? ' and ' + t.where : ''}`);
    out.push(...rows);
  }
  return out.sort((a, b) => b.deleted_at - a.deleted_at);
}

/** Keep cover_file_id pointing at the current cover (or nothing) after files change. */
export async function syncCover(q: Q, owner_type: string, owner_id: string | null) {
  if (!owner_id || (owner_type !== 'beat' && owner_type !== 'release')) return;
  const table = owner_type === 'beat' ? 'beats' : 'releases';
  await q.query(
    `update saxtrap.${table} set cover_file_id = (select id from saxtrap.files where owner_type = $2::text and owner_id = $1::text::uuid and slot = 'cover'
        and is_current and upload_state = 'complete' and deleted_at is null limit 1)
     where id = $1::text::uuid`, [owner_id, owner_type]);
}

async function afterFileChange(q: Q, id: string) {
  const f = (await q.query<{ owner_type: string; owner_id: string | null; slot: Slot }>(`select owner_type, owner_id, slot from saxtrap.files where id = $1::text::uuid`, [id]))[0];
  if (!f) return;
  await recomputeCurrent(q, f.owner_type, f.owner_id, f.slot);
  if (f.slot === 'cover') await syncCover(q, f.owner_type, f.owner_id);
}

export async function softDelete(q: Q, kind: TrashKind, id: string): Promise<string> {
  const t = T[kind];
  const r = await q.query<{ title: string }>(`update saxtrap.${t.table} t set deleted_at = now() where t.id = $1::text::uuid and t.deleted_at is null returning ${t.title} as title`, [id]);
  if (!r[0]) throw new HttpError(404, 'That is already gone.');
  if (kind === 'file') await afterFileChange(q, id);
  return r[0].title;
}

export async function restore(q: Q, kind: TrashKind, id: string): Promise<string> {
  const t = T[kind];
  const cur = await q.query<any>(`select t.*, ${t.title} as _title from saxtrap.${t.table} t where t.id = $1::text::uuid and t.deleted_at is not null`, [id]);
  if (!cur[0]) throw new HttpError(404, 'That is not in Trash any more.');
  if (kind === 'beat') await q.query(`update saxtrap.beats set slug = $2::text where id = $1::text::uuid`, [id, await freeSlug(q, cur[0].title, id)]);
  if (kind === 'post') {
    const dup = await q.query(`select 1 from saxtrap.posts where beat_id = $1::text::uuid and platform = $2::text and deleted_at is null`, [cur[0].beat_id, cur[0].platform]);
    if (dup.length) throw new HttpError(409, 'That beat already has a post for this platform. Delete that one first.');
  }
  if (kind === 'task' && cur[0].auto_key) {
    const dup = await q.query(`select 1 from saxtrap.tasks where auto_key = $1::text and deleted_at is null`, [cur[0].auto_key]);
    if (dup.length) await q.query(`update saxtrap.tasks set auto_key = null where id = $1::text::uuid`, [id]);
  }
  await q.query(`update saxtrap.${t.table} set deleted_at = null where id = $1::text::uuid`, [id]);
  if (kind === 'file') await afterFileChange(q, id);
  return cur[0]._title;
}

async function dropFiles(q: Q, where: string, params: unknown[]): Promise<string[]> {
  const rows = await q.query<{ storage_path: string; thumb_path: string | null }>(`delete from saxtrap.files where ${where} returning storage_path, thumb_path`, params);
  return rows.flatMap((r) => (r.thumb_path ? [r.storage_path, r.thumb_path] : [r.storage_path]));
}

/** Delete forever. Returns the storage paths whose objects must be removed after the transaction commits. */
export async function purge(q: Q, kind: TrashKind, id: string): Promise<string[]> {
  const t = T[kind];
  const cur = await q.query(`select 1 from saxtrap.${t.table} where id = $1::text::uuid and deleted_at is not null`, [id]);
  if (!cur[0]) throw new HttpError(404, 'That is not in Trash any more.');
  let paths: string[] = [];
  if (kind === 'file') {
    const f = (await q.query<{ owner_type: string; owner_id: string | null; slot: Slot }>(`select owner_type, owner_id, slot from saxtrap.files where id = $1::text::uuid`, [id]))[0];
    paths = await dropFiles(q, `id = $1::text::uuid`, [id]);
    await recomputeCurrent(q, f.owner_type, f.owner_id, f.slot);
    return paths;
  }
  if (kind === 'beat' || kind === 'release' || kind === 'idea') {
    paths = await dropFiles(q, `owner_type = $2::text and owner_id = $1::text::uuid`, [id, kind]);
    await q.query(`delete from saxtrap.comments where target_type = $2::text and target_id = $1::text::uuid`, [id, kind]);
    if (kind !== 'idea') await q.query(`delete from saxtrap.links where scope = $2::text and owner_id = $1::text::uuid`, [id, kind]);
  }
  await q.query(`delete from saxtrap.${t.table} where id = $1::text::uuid`, [id]);
  return paths;
}

/** Old file versions can be purged by hand without passing through Trash. */
export async function purgeOldVersion(q: Q, id: string): Promise<string[]> {
  const f = (await q.query<{ is_current: boolean }>(`select is_current from saxtrap.files where id = $1::text::uuid and upload_state = 'complete'`, [id]))[0];
  if (!f) throw new HttpError(404, 'That file is not here any more.');
  if (f.is_current) throw new HttpError(400, 'That is the current version. Delete it instead.');
  return dropFiles(q, `id = $1::text::uuid`, [id]);
}

/** Everything in Trash for more than 30 days (or all of it when `all`). */
export async function purgeExpired(q: Q, all = false): Promise<{ paths: string[]; count: number }> {
  const paths: string[] = []; let count = 0;
  // beats and releases first: they take their files with them
  for (const kind of ['beat', 'release', 'idea', 'file', 'post', 'task', 'link', 'comment'] as TrashKind[]) {
    const rows = await q.query<{ id: string }>(`select id from saxtrap.${T[kind].table} where deleted_at is not null${all ? '' : ` and deleted_at < now() - interval '30 days'`}`);
    for (const r of rows) {
      try { paths.push(...await purge(q, kind, r.id)); count++; } catch (e) { if (!(e instanceof HttpError)) throw e; }
    }
  }
  return { paths, count };
}

export type { Role };
