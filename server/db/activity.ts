import type { Activity, ActivityType, Role, Section } from '../../shared/types';
import type { Q } from './index';

/** Every write adds one activity row in its own transaction. */
export async function logActivity(q: Q, by: Role, type: ActivityType, section: Section, text: string, ref_type: string | null = null, ref_id: string | null = null, meta: Record<string, unknown> = {}) {
  await q.query(
    `insert into saxtrap.activity (by, type, section, text, ref_type, ref_id, meta) values ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text::uuid, $7::text::jsonb)`,
    [by, type, section, text.slice(0, 400), ref_type, ref_id, JSON.stringify(meta)],
  );
}

export const listActivity = (q: Q, limit = 500) =>
  q.query<Activity>(`select id, at, by, type, section, text, ref_type, ref_id, meta from saxtrap.activity order by id desc limit $1::int`, [limit]);

/** Idempotency: true when this op id was already applied. Old ids are pruned now and then. */
export async function opAlreadySeen(q: Q, opId: string): Promise<boolean> {
  const r = await q.query(`insert into saxtrap.ops_seen (id) values ($1::text) on conflict (id) do nothing returning id`, [opId]);
  if (Math.random() < 0.02) await q.query(`delete from saxtrap.ops_seen where at < now() - interval '7 days'`);
  return r.length === 0;
}

export async function markSeen(q: Q, member: Role, section: string) {
  await q.query(
    `insert into saxtrap.seen (member_id, section, at) values ($1::text, $2::text, now()) on conflict (member_id, section) do update set at = now()`,
    [member, section.slice(0, 40)],
  );
}
export async function seenFor(q: Q, member: Role): Promise<Record<string, number>> {
  const rows = await q.query<{ section: string; at: number }>(`select section, at from saxtrap.seen where member_id = $1::text`, [member]);
  return Object.fromEntries(rows.map((r) => [r.section, r.at]));
}

// ---------- PIN attempt limiting ----------
export async function lockedMinutes(q: Q, key: string): Promise<number> {
  const r = await q.query<{ lock_until: number | null }>(`select lock_until from saxtrap.login_attempts where key = $1::text`, [key]);
  const until = r[0]?.lock_until;
  return until && until > Date.now() ? Math.ceil((until - Date.now()) / 60000) : 0;
}
export async function recordAttempt(q: Q, key: string, failed: boolean) {
  if (!failed) { await q.query(`delete from saxtrap.login_attempts where key = $1::text`, [key]); return; }
  await q.query(
    `insert into saxtrap.login_attempts (key, n, first_at) values ($1::text, 1, now())
     on conflict (key) do update set
       n = case when saxtrap.login_attempts.first_at < now() - interval '15 minutes' then 1 else saxtrap.login_attempts.n + 1 end,
       first_at = case when saxtrap.login_attempts.first_at < now() - interval '15 minutes' then now() else saxtrap.login_attempts.first_at end,
       lock_until = case when saxtrap.login_attempts.first_at >= now() - interval '15 minutes' and saxtrap.login_attempts.n + 1 >= 8 then now() + interval '10 minutes' else null end`,
    [key],
  );
  if (Math.random() < 0.05) await q.query(`delete from saxtrap.login_attempts where first_at < now() - interval '1 day'`);
}
