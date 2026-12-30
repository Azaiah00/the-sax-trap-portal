import { slugify } from '../../shared/pipeline';
import type { Beat, BeatStatus, Role } from '../../shared/types';
import { buildSet, HttpError, insertRow, type Q, type Spec } from './index';

export const BEAT_COLS = `id, title, slug, status, bpm::float8 as bpm, musical_key, genres, moods, vibe, notes, caption, hashtags,
  release_id, release_sort, release_date::text as release_date, cover_file_id, claimed_by, claimed_at, visuals_ready_at, approved_at,
  changes_requested_at, changes_note, created_by, created_at, updated_at, deleted_at`;

export const BEAT_PATCH: Spec = {
  title: 'text', bpm: 'num', musical_key: 'text', genres: 'arr', moods: 'arr', vibe: 'text', notes: 'text', caption: 'text', hashtags: 'text',
  release_id: 'uuid', release_sort: 'int', release_date: 'date', cover_file_id: 'uuid',
};

export const listBeats = (q: Q) => q.query<Beat>(`select ${BEAT_COLS} from saxtrap.beats where deleted_at is null order by created_at desc`);

export async function getBeat(q: Q, id: string, lock = false): Promise<Beat> {
  const r = await q.query<Beat>(`select ${BEAT_COLS} from saxtrap.beats where id = $1::text::uuid and deleted_at is null${lock ? ' for update' : ''}`, [id]);
  if (!r[0]) throw new HttpError(404, 'That beat is not here any more.');
  return r[0];
}

export async function freeSlug(q: Q, title: string, exceptId?: string): Promise<string> {
  const base = slugify(title);
  const taken = new Set((await q.query<{ slug: string }>(
    `select slug from saxtrap.beats where deleted_at is null and slug like $1::text || '%' and ($2::text is null or id <> $2::text::uuid)`, [base, exceptId ?? null],
  )).map((r) => r.slug));
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
}

export async function createBeat(q: Q, v: Partial<Beat> & { id: string; title: string }, by: Role) {
  const slug = await freeSlug(q, v.title);
  await insertRow(q, 'beats', { ...v, slug, created_by: by }, { id: 'uuid', slug: 'text', created_by: 'text', ...BEAT_PATCH });
}

export async function updateBeat(q: Q, id: string, patch: Record<string, unknown>) {
  const p = { ...patch };
  const s = buildSet(p, BEAT_PATCH, 2);
  if (!s.sql) return [];
  let extra = '';
  const params: unknown[] = [id, ...s.params];
  if (typeof p.title === 'string') { params.push(await freeSlug(q, p.title, id)); extra = `, slug = $${params.length}::text`; }
  await q.query(`update saxtrap.beats set ${s.sql}${extra} where id = $1::text::uuid and deleted_at is null`, params);
  return s.fields;
}

/** Set the status and the timestamps that belong to it. */
export async function setBeatStatus(q: Q, id: string, status: BeatStatus) {
  await q.query(
    `update saxtrap.beats set status = $2::text,
       visuals_ready_at = case when $2::text = 'visuals_ready' then now() when $2::text in ('uploaded','in_visuals') then null else visuals_ready_at end,
       approved_at = case when $2::text = 'approved' and approved_at is null then now() when $2::text in ('uploaded','in_visuals','visuals_ready') then null else approved_at end,
       changes_requested_at = case when $2::text in ('visuals_ready','approved','scheduled','posted') then null else changes_requested_at end
     where id = $1::text::uuid`, [id, status]);
}

export async function setClaim(q: Q, id: string, by: Role | null) {
  await q.query(`update saxtrap.beats set claimed_by = $2::text, claimed_at = case when $2::text is null then null else now() end where id = $1::text::uuid`, [id, by]);
}

export async function markChangesRequested(q: Q, id: string, note: string) {
  await q.query(`update saxtrap.beats set changes_requested_at = now(), changes_note = $2::text where id = $1::text::uuid`, [id, note.slice(0, 2000)]);
}

/** Put beats in a release in the given order; beats left out leave the release. */
export async function setReleaseBeats(q: Q, releaseId: string, beatIds: string[]) {
  await q.query(`update saxtrap.beats set release_id = null, release_sort = 0 where release_id = $1::text::uuid and not (id::text = any(array(select jsonb_array_elements_text($2::text::jsonb))))`, [releaseId, JSON.stringify(beatIds)]);
  for (let i = 0; i < beatIds.length; i++) {
    await q.query(`update saxtrap.beats set release_id = $1::text::uuid, release_sort = $3::int where id = $2::text::uuid and deleted_at is null`, [releaseId, beatIds[i], i]);
  }
}
