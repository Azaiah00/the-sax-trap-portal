import type { Link, Role } from '../../shared/types';
import { buildSet, insertRow, type Q, type Spec } from './index';

export const LINK_COLS = `id, scope, owner_id, category, platform, label, url, handle, notes, sort, added_by, created_at, updated_at, deleted_at`;
const PATCH: Spec = { category: 'text', platform: 'text', label: 'text', url: 'text', handle: 'text', notes: 'text', sort: 'int' };

export const listLinks = (q: Q) => q.query<Link>(`select ${LINK_COLS} from saxtrap.links where deleted_at is null order by sort, created_at`);

export async function createLink(q: Q, v: Partial<Link> & { id: string; url: string }, by: Role) {
  const r = await q.query<{ n: number }>(`select coalesce(max(sort), -1)::int + 1 as n from saxtrap.links where deleted_at is null and scope = $1::text`, [v.scope || 'label']);
  await insertRow(q, 'links', { ...v, sort: r[0].n, added_by: by }, { id: 'uuid', scope: 'text', owner_id: 'uuid', added_by: 'text', ...PATCH });
}
export async function updateLink(q: Q, id: string, patch: Record<string, unknown>) {
  const s = buildSet(patch, PATCH, 2);
  if (s.sql) await q.query(`update saxtrap.links set ${s.sql} where id = $1::text::uuid and deleted_at is null`, [id, ...s.params]);
}
export async function reorderLinks(q: Q, ids: string[]) {
  for (let i = 0; i < ids.length; i++) await q.query(`update saxtrap.links set sort = $2::int where id = $1::text::uuid`, [ids[i], i]);
}
