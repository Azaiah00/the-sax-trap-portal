/** Releases, ideas, comments and settings: small tables with plain create and update. */
import type { Comment, Idea, PlatformDef, Release, Role } from '../../shared/types';
import { buildSet, insertRow, type Q, type Spec } from './index';

// ---------- releases ----------
export const RELEASE_COLS = `id, title, kind, status, release_date::text as release_date, notes, cover_file_id, created_by, created_at, updated_at, deleted_at`;
const RELEASE_PATCH: Spec = { title: 'text', kind: 'text', status: 'text', release_date: 'date', notes: 'text', cover_file_id: 'uuid' };
export const listReleases = (q: Q) => q.query<Release>(`select ${RELEASE_COLS} from saxtrap.releases where deleted_at is null order by coalesce(release_date, created_at::date) desc, created_at desc`);
export async function createRelease(q: Q, v: Partial<Release> & { id: string; title: string }, by: Role) {
  await insertRow(q, 'releases', { ...v, created_by: by }, { id: 'uuid', created_by: 'text', ...RELEASE_PATCH });
}
export async function updateRelease(q: Q, id: string, patch: Record<string, unknown>) {
  const s = buildSet(patch, RELEASE_PATCH, 2);
  if (s.sql) await q.query(`update saxtrap.releases set ${s.sql} where id = $1::text::uuid and deleted_at is null`, [id, ...s.params]);
}

// ---------- ideas ----------
export const IDEA_COLS = `id, title, body, tags, status, beat_id, created_by, created_at, updated_at, deleted_at`;
const IDEA_PATCH: Spec = { title: 'text', body: 'text', tags: 'arr', status: 'text', beat_id: 'uuid' };
export const listIdeas = (q: Q) => q.query<Idea>(`select ${IDEA_COLS} from saxtrap.ideas where deleted_at is null order by created_at desc`);
export async function createIdea(q: Q, v: Partial<Idea> & { id: string; title: string }, by: Role) {
  await insertRow(q, 'ideas', { ...v, created_by: by }, { id: 'uuid', created_by: 'text', ...IDEA_PATCH });
}
export async function updateIdea(q: Q, id: string, patch: Record<string, unknown>) {
  const s = buildSet(patch, IDEA_PATCH, 2);
  if (s.sql) await q.query(`update saxtrap.ideas set ${s.sql} where id = $1::text::uuid and deleted_at is null`, [id, ...s.params]);
}

// ---------- comments ----------
export const COMMENT_COLS = `id, target_type, target_id, parent_id, body, at_seconds::float8 as at_seconds, file_id, created_by, created_at, deleted_at`;
export const listComments = (q: Q) => q.query<Comment>(`select ${COMMENT_COLS} from saxtrap.comments where deleted_at is null order by created_at`);
export async function createComment(q: Q, v: { id?: string; target_type: string; target_id: string; parent_id?: string | null; body: string; at_seconds?: number | null; file_id?: string | null }, by: Role) {
  await insertRow(q, 'comments', { ...v, created_by: by }, { id: 'uuid', target_type: 'text', target_id: 'uuid', parent_id: 'uuid', body: 'text', at_seconds: 'num', file_id: 'uuid', created_by: 'text' });
}

// ---------- settings ----------
export async function getPlatforms(q: Q): Promise<PlatformDef[]> {
  const r = await q.query<{ value: PlatformDef[] }>(`select value from saxtrap.settings where key = 'platforms'`);
  return Array.isArray(r[0]?.value) ? r[0].value : [];
}
export async function setSetting(q: Q, key: string, value: unknown, by: Role) {
  await q.query(
    `insert into saxtrap.settings (key, value, updated_by, updated_at) values ($1::text, $2::text::jsonb, $3::text, now())
     on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`, [key, JSON.stringify(value), by]);
}
export const listMembers = (q: Q) => q.query(`select id, name, title, color from saxtrap.members order by id desc`);
