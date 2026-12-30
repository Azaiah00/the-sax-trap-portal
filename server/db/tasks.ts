import type { Role, Task } from '../../shared/types';
import { buildSet, insertRow, type Q, type Spec } from './index';

export const TASK_COLS = `id, title, notes, beat_id, assignee, status, due_on::text as due_on, done_at, auto_key, created_by, created_at, updated_at, deleted_at`;
const PATCH: Spec = { title: 'text', notes: 'text', beat_id: 'uuid', assignee: 'text', status: 'text', due_on: 'date' };

export const listTasks = (q: Q) => q.query<Task>(`select ${TASK_COLS} from saxtrap.tasks where deleted_at is null order by created_at desc`);

export async function createTask(q: Q, v: Partial<Task> & { id?: string; title: string }, by: Role) {
  await insertRow(q, 'tasks', { ...v, created_by: by }, { id: 'uuid', auto_key: 'text', created_by: 'text', ...PATCH });
}
export async function updateTask(q: Q, id: string, patch: Record<string, unknown>) {
  const s = buildSet(patch, PATCH, 2);
  if (!s.sql) return;
  const done = 'status' in patch ? `, done_at = case when $${s.params.length + 2}::text = 'done' then coalesce(done_at, now()) else null end` : '';
  await q.query(`update saxtrap.tasks set ${s.sql}${done} where id = $1::text::uuid and deleted_at is null`, 'status' in patch ? [id, ...s.params, patch.status] : [id, ...s.params]);
}

/** Open (or reopen) the one task the pipeline keeps for this key. */
export async function openAutoTask(q: Q, auto_key: string, title: string, beat_id: string, assignee: Role | null, status: 'todo' | 'doing', by: Role) {
  const cur = await q.query<{ id: string }>(`select id from saxtrap.tasks where auto_key = $1::text and deleted_at is null`, [auto_key]);
  if (cur[0]) {
    await q.query(`update saxtrap.tasks set status = $2::text, done_at = null, assignee = $3::text, title = $4::text where id = $1::text::uuid`, [cur[0].id, status, assignee, title]);
  } else {
    await createTask(q, { title, beat_id, assignee, status, auto_key }, by);
  }
}
export async function closeAutoTask(q: Q, auto_key: string) {
  await q.query(`update saxtrap.tasks set status = 'done', done_at = coalesce(done_at, now()) where auto_key = $1::text and deleted_at is null and status <> 'done'`, [auto_key]);
}
export async function assignAutoTask(q: Q, auto_key: string, assignee: Role | null, status: 'todo' | 'doing') {
  await q.query(`update saxtrap.tasks set assignee = $2::text, status = $3::text where auto_key = $1::text and deleted_at is null and status <> 'done'`, [auto_key, assignee, status]);
}
