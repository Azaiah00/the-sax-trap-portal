import { plannedPosts } from '../../shared/pipeline';
import type { Beat, PlatformDef, Post, Role } from '../../shared/types';
import { HttpError, insertRow, type Q } from './index';

export const POST_COLS = `id, beat_id, platform, file_id, title, caption, hashtags, scheduled_for, status, posted_url, posted_at, posted_by, created_by, created_at, updated_at, deleted_at`;

export const listPosts = (q: Q) => q.query<Post>(`select ${POST_COLS} from saxtrap.posts where deleted_at is null order by created_at`);
export const postsForBeat = (q: Q, beatId: string) => q.query<Post>(`select ${POST_COLS} from saxtrap.posts where beat_id = $1::text::uuid and deleted_at is null order by created_at`, [beatId]);

export async function getPost(q: Q, id: string): Promise<Post> {
  const r = await q.query<Post>(`select ${POST_COLS} from saxtrap.posts where id = $1::text::uuid and deleted_at is null for update`, [id]);
  if (!r[0]) throw new HttpError(404, 'That post is not here any more.');
  return r[0];
}

/**
 * On approval: one planned post per platform, pointed at the visual with the matching aspect.
 * A platform that already has a post keeps it; if it is not posted yet it is re-pointed at the current visual.
 */
export async function ensurePosts(q: Q, beat: Beat, platforms: PlatformDef[], visuals: { v16x9: string | null; v9x16: string | null }, by: Role): Promise<number> {
  const existing = await postsForBeat(q, beat.id);
  let made = 0;
  for (const p of plannedPosts(platforms, visuals)) {
    const cur = existing.find((x) => x.platform === p.platform);
    if (cur) {
      if (cur.status !== 'posted' && p.file_id && cur.file_id !== p.file_id) await q.query(`update saxtrap.posts set file_id = $2::text::uuid where id = $1::text::uuid`, [cur.id, p.file_id]);
      continue;
    }
    await insertRow(q, 'posts', { beat_id: beat.id, platform: p.platform, file_id: p.file_id, title: beat.title, created_by: by },
      { beat_id: 'uuid', platform: 'text', file_id: 'uuid', title: 'text', created_by: 'text' });
    made++;
  }
  return made;
}

export async function createPost(q: Q, v: { id: string; beat_id: string; platform: string; file_id: string | null; title: string }, by: Role) {
  const dup = await q.query(`select 1 from saxtrap.posts where beat_id = $1::text::uuid and platform = $2::text and deleted_at is null`, [v.beat_id, v.platform]);
  if (dup.length) throw new HttpError(409, 'That platform already has a post on this beat.');
  await insertRow(q, 'posts', { ...v, created_by: by }, { id: 'uuid', beat_id: 'uuid', platform: 'text', file_id: 'uuid', title: 'text', created_by: 'text' });
}

export async function updatePost(q: Q, id: string, p: Partial<Post>) {
  const has = (k: keyof Post) => k in p && p[k] !== undefined;
  await q.query(
    `update saxtrap.posts set
       caption = case when $2::boolean then $3::text else caption end,
       hashtags = case when $4::boolean then $5::text else hashtags end,
       scheduled_for = case when $6::boolean then to_timestamp($7::float8 / 1000.0) else scheduled_for end,
       status = case when $8::boolean then $9::text else status end,
       file_id = case when $10::boolean then $11::text::uuid else file_id end,
       posted_url = case when $12::boolean then $13::text else posted_url end,
       posted_at = case when $14::boolean then to_timestamp($15::float8 / 1000.0) else posted_at end,
       posted_by = case when $16::boolean then $17::text else posted_by end
     where id = $1::text::uuid`,
    [id, has('caption'), p.caption ?? null, has('hashtags'), p.hashtags ?? null, has('scheduled_for'), p.scheduled_for ?? null, has('status'), p.status ?? null,
      has('file_id'), p.file_id ?? null, has('posted_url'), p.posted_url ?? null, has('posted_at'), p.posted_at ?? null, has('posted_by'), p.posted_by ?? null]);
}
