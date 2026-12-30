/**
 * Every change to the portal's data, one function per op type. The handler runs applyOp inside one
 * transaction together with the op id (idempotency) so a retried request never doubles a write.
 * Each op writes its own activity row. Storage objects to remove are collected in ctx.remove and
 * deleted after the transaction commits.
 */
import { IDEA_STATUSES, LINK_CATEGORIES, RELEASE_KINDS, RELEASE_STATUSES, TASK_STATUSES } from '../shared/brand';
import { cleanHandle, normalizeUrl } from '../shared/links';
import { isStatus, postStatusFor, reviewTaskKey, visualsTaskKey } from '../shared/pipeline';
import type { Op, PlatformDef, Role, Section, TrashKind } from '../shared/types';
import { ROLES } from '../shared/types';
import { logActivity, markSeen } from './db/activity';
import { createBeat, getBeat, setReleaseBeats, updateBeat } from './db/beats';
import { currentVisuals, getFile, updateFile } from './db/files';
import { HttpError, str, uuid, type Q } from './db/index';
import { createLink, reorderLinks, updateLink } from './db/links';
import { createComment, createIdea, createRelease, getPlatforms, setSetting, updateIdea, updateRelease } from './db/misc';
import { createPost, getPost, updatePost } from './db/posts';
import { createTask, updateTask } from './db/tasks';
import { isTrashKind, purge, purgeExpired, purgeOldVersion, restore, softDelete } from './db/trash';
import * as pipe from './pipeline';

export interface OpCtx { q: Q; by: Role; remove: string[] }

const oneOf = <T extends string>(v: unknown, list: readonly T[], what: string): T => {
  if (typeof v !== 'string' || !list.includes(v as T)) throw new HttpError(400, `Bad ${what}.`);
  return v as T;
};
const need = (v: unknown, what: string, max = 200) => {
  const s = str(v, max).trim();
  if (!s) throw new HttpError(400, `${what} is needed.`);
  return s;
};
const tags = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map((x) => str(x, 40).trim()).filter(Boolean))].slice(0, 20) : undefined);
const optUuid = (v: unknown) => (v === null || v === '' || v === undefined ? null : uuid(v));
const optDate = (v: unknown) => {
  if (v === null || v === '' || v === undefined) return null;
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new HttpError(400, 'Bad date.');
  return v;
};
const optRole = (v: unknown) => (v === null || v === '' || v === undefined ? null : oneOf(v, ROLES, 'person'));
const optBpm = (v: unknown) => {
  if (v === null || v === '' || v === undefined) return null;
  const n = Number(v);
  if (!(n >= 30 && n <= 400)) throw new HttpError(400, 'BPM must be between 30 and 400.');
  return Math.round(n * 100) / 100;
};
function pick(src: any, map: Record<string, (v: unknown) => unknown>) {
  const out: Record<string, unknown> = {};
  for (const k in map) if (src && k in src && src[k] !== undefined) out[k] = map[k](src[k]);
  return out;
}

const BEAT_FIELDS = {
  bpm: optBpm, musical_key: (v: unknown) => str(v, 30) || null, genres: tags, moods: tags, vibe: (v: unknown) => str(v, 4000), notes: (v: unknown) => str(v, 4000),
  caption: (v: unknown) => str(v, 5000), hashtags: (v: unknown) => str(v, 1000), release_id: optUuid, release_date: optDate,
};
const SECTION_OF: Record<TrashKind, Section> = { beat: 'beats', file: 'beats', link: 'links', task: 'tracker', idea: 'ideas', post: 'post', release: 'releases', comment: 'beats' };

async function linkFields(a: any, creating: boolean) {
  const out = pick(a, {
    category: (v) => oneOf(v, LINK_CATEGORIES.map((c) => c.id), 'category'), platform: (v) => str(v, 60).trim(), label: (v) => str(v, 120).trim(),
    handle: (v) => cleanHandle(str(v, 80)), notes: (v) => str(v, 1000),
  });
  if (creating || a.url !== undefined) {
    const u = normalizeUrl(str(a.url, 2100));
    if (!u.ok) throw new HttpError(400, u.error);
    out.url = u.url;
  }
  return out;
}

/** The name people know a platform by, for the activity log. */
const titleOf = async (q: Q, table: 'tasks' | 'releases' | 'ideas', id: string) => (await q.query<{ title: string }>(`select title from saxtrap.${table} where id = $1::text::uuid`, [id]))[0]?.title || 'something';
const platName = async (q: Q, id: string) => (await getPlatforms(q)).find((x) => x.id === id)?.label || id;

export async function applyOp(ctx: OpCtx, op: Op): Promise<unknown> {
  const { q, by } = ctx;
  const a = op.args || {};
  switch (op.type) {
    // ---------- beats ----------
    case 'beat.create': {
      const id = uuid(a.id); const title = need(a.title, 'A title');
      await createBeat(q, { id, title, ...pick(a, BEAT_FIELDS) } as any, by);
      await pipe.onBeatCreated(q, { id, title }, by);
      await logActivity(q, by, 'create', 'beats', `added the beat ${title}`, 'beat', id);
      return { id };
    }
    case 'beat.update': {
      const id = uuid(a.id); const b = await getBeat(q, id, true);
      const patch = pick(a.patch, { title: (v) => need(v, 'A title'), ...BEAT_FIELDS });
      const fields = await updateBeat(q, id, patch);
      if (typeof patch.title === 'string' && patch.title !== b.title) {
        await q.query(`update saxtrap.tasks set title = $2::text where auto_key = $1::text and deleted_at is null`, [visualsTaskKey(id), `Make visuals for ${patch.title}`]);
        await q.query(`update saxtrap.tasks set title = $2::text where auto_key = $1::text and deleted_at is null`, [reviewTaskKey(id), `Review visuals for ${patch.title}`]);
      }
      if (fields.length) await logActivity(q, by, 'update', 'beats', `updated ${(patch.title as string) || b.title}`, 'beat', id, { fields });
      return null;
    }
    case 'beat.claim': await pipe.claim(q, uuid(a.id), by); return null;
    case 'beat.unclaim': await pipe.unclaim(q, uuid(a.id), by); return null;
    case 'beat.status': {
      if (!isStatus(a.status)) throw new HttpError(400, 'Bad status.');
      await pipe.setStatusManually(q, uuid(a.id), a.status, by); return null;
    }
    case 'beat.approve': await pipe.approve(q, uuid(a.id), by); return null;
    case 'beat.changes': await pipe.requestChanges(q, uuid(a.id), need(a.note, 'A note on what should change', 2000), by); return null;

    // ---------- files ----------
    case 'file.update': {
      const f = await getFile(q, uuid(a.id));
      await updateFile(q, f.id, { label: a.patch?.label !== undefined ? str(a.patch.label, 120) : undefined });
      await logActivity(q, by, 'update', 'beats', `labelled ${f.name}`, 'file', f.id);
      return null;
    }
    case 'file.purgeVersion': {
      const f = await getFile(q, uuid(a.id));
      ctx.remove.push(...await purgeOldVersion(q, f.id));
      await logActivity(q, by, 'delete', 'beats', `removed an old version of ${f.name} for good`, 'file', null);
      return null;
    }

    // ---------- posts ----------
    case 'post.create': {
      const id = uuid(a.id); const b = await getBeat(q, uuid(a.beat_id), true);
      const platforms = await getPlatforms(q);
      const p = platforms.find((x) => x.id === a.platform);
      if (!p) throw new HttpError(400, 'Pick a platform from the list.');
      const v = await currentVisuals(q, b.id);
      await createPost(q, { id, beat_id: b.id, platform: p.id, file_id: p.aspect === '16:9' ? v.v16x9 : v.v9x16, title: b.title }, by);
      await pipe.onPostsChanged(q, b.id, by);
      await logActivity(q, by, 'create', 'post', `added a ${p.label} post for ${b.title}`, 'post', id);
      return { id };
    }
    case 'post.update': {
      const p = await getPost(q, uuid(a.id));
      const patch: any = pick(a.patch, {
        caption: (v) => str(v, 5000), hashtags: (v) => str(v, 1000), file_id: optUuid,
        scheduled_for: (v) => (v === null || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : (() => { throw new HttpError(400, 'Bad date.'); })()),
        status: (v) => oneOf(v, ['planned', 'ready', 'skipped'] as const, 'status'),
      });
      const when = 'scheduled_for' in patch ? patch.scheduled_for : p.scheduled_for;
      // skipped is set by hand; anything else follows from whether the post has a date
      if (patch.status !== 'skipped') patch.status = postStatusFor(patch.status ? 'planned' : p.status, when);
      await updatePost(q, p.id, patch);
      await pipe.onPostsChanged(q, p.beat_id, by);
      const what = 'scheduled_for' in (a.patch || {}) ? (when ? 'scheduled' : 'unscheduled') : patch.status === 'skipped' ? 'skipped' : 'updated';
      await logActivity(q, by, 'update', 'post', `${what} the ${await platName(q, p.platform)} post for ${(await getBeat(q, p.beat_id)).title}`, 'post', p.id, { beat_id: p.beat_id, scheduled_for: when });
      return null;
    }
    case 'post.posted': {
      const p = await getPost(q, uuid(a.id));
      let url: string | null = null;
      if (str(a.url).trim()) { const u = normalizeUrl(str(a.url, 2100)); if (!u.ok || u.url.startsWith('mailto:')) throw new HttpError(400, u.ok ? 'Paste the link to the live post.' : u.error); url = u.url; }
      await updatePost(q, p.id, { status: 'posted', posted_url: url, posted_at: Date.now(), posted_by: by });
      const b = await getBeat(q, p.beat_id);
      await logActivity(q, by, 'post', 'post', `posted ${b.title} on ${await platName(q, p.platform)}`, 'post', p.id, { beat_id: p.beat_id, url });
      await pipe.onPostsChanged(q, p.beat_id, by);
      return null;
    }
    case 'post.unpost': {
      const p = await getPost(q, uuid(a.id));
      await updatePost(q, p.id, { status: postStatusFor('planned', p.scheduled_for), posted_url: null, posted_at: null, posted_by: null });
      await pipe.onPostsChanged(q, p.beat_id, by);
      await logActivity(q, by, 'update', 'post', `marked the ${await platName(q, p.platform)} post as not posted`, 'post', p.id, { beat_id: p.beat_id });
      return null;
    }

    // ---------- links ----------
    case 'link.create': {
      const id = uuid(a.id); const scope = oneOf(a.scope ?? 'label', ['label', 'beat', 'release'] as const, 'scope');
      const f = await linkFields(a, true);
      await createLink(q, { id, scope, owner_id: scope === 'label' ? null : uuid(a.owner_id), ...f } as any, by);
      await logActivity(q, by, 'create', 'links', `added the link ${f.label || f.platform || f.url}`, 'link', id);
      return { id };
    }
    case 'link.update': {
      const id = uuid(a.id); const f = await linkFields(a.patch || {}, false);
      await updateLink(q, id, f);
      await logActivity(q, by, 'update', 'links', `updated a link`, 'link', id);
      return null;
    }
    case 'link.reorder': {
      const ids = (Array.isArray(a.ids) ? a.ids : []).slice(0, 500).map((x: unknown) => uuid(x));
      await reorderLinks(q, ids);
      await logActivity(q, by, 'update', 'links', `reordered the links`, null, null);
      return null;
    }

    // ---------- tasks ----------
    case 'task.create': {
      const id = uuid(a.id); const title = need(a.title, 'A title');
      await createTask(q, { id, title, ...pick(a, { notes: (v) => str(v, 4000), assignee: optRole, due_on: optDate, beat_id: optUuid }) } as any, by);
      await logActivity(q, by, 'create', 'tracker', `added the task ${title}`, 'task', id);
      return { id };
    }
    case 'task.update': {
      const id = uuid(a.id);
      const patch = pick(a.patch, { title: (v) => need(v, 'A title'), notes: (v) => str(v, 4000), assignee: optRole, due_on: optDate, beat_id: optUuid, status: (v) => oneOf(v, TASK_STATUSES.map((s) => s.id), 'status') });
      await updateTask(q, id, patch);
      await logActivity(q, by, patch.status ? 'status' : 'update', 'tracker', patch.status === 'done' ? `finished the task ${await titleOf(q, 'tasks', id)}` : `updated the task ${await titleOf(q, 'tasks', id)}`, 'task', id, patch.status ? { status: patch.status } : {});
      return null;
    }

    // ---------- releases ----------
    case 'release.create': {
      const id = uuid(a.id); const title = need(a.title, 'A title');
      await createRelease(q, { id, title, ...pick(a, { kind: (v) => oneOf(v, RELEASE_KINDS.map((k) => k.id), 'kind'), release_date: optDate, notes: (v) => str(v, 4000) }) } as any, by);
      await logActivity(q, by, 'create', 'releases', `started the release ${title}`, 'release', id);
      return { id };
    }
    case 'release.update': {
      const id = uuid(a.id);
      await updateRelease(q, id, pick(a.patch, { title: (v) => need(v, 'A title'), kind: (v) => oneOf(v, RELEASE_KINDS.map((k) => k.id), 'kind'), status: (v) => oneOf(v, RELEASE_STATUSES.map((k) => k.id), 'status'), release_date: optDate, notes: (v) => str(v, 4000) }));
      await logActivity(q, by, 'update', 'releases', `updated the release ${await titleOf(q, 'releases', id)}`, 'release', id);
      return null;
    }
    case 'release.beats': {
      const id = uuid(a.id);
      await setReleaseBeats(q, id, (Array.isArray(a.beatIds) ? a.beatIds : []).slice(0, 500).map((x: unknown) => uuid(x)));
      await logActivity(q, by, 'update', 'releases', `changed the beats in ${await titleOf(q, 'releases', id)}`, 'release', id);
      return null;
    }

    // ---------- ideas ----------
    case 'idea.create': {
      const id = uuid(a.id); const title = need(a.title, 'A title');
      await createIdea(q, { id, title, ...pick(a, { body: (v) => str(v, 8000), tags, beat_id: optUuid }) } as any, by);
      await logActivity(q, by, 'create', 'ideas', `dropped the idea ${title}`, 'idea', id);
      return { id };
    }
    case 'idea.update': {
      const id = uuid(a.id);
      const patch = pick(a.patch, { title: (v) => need(v, 'A title'), body: (v) => str(v, 8000), tags, beat_id: optUuid, status: (v) => oneOf(v, IDEA_STATUSES.map((s) => s.id), 'status') });
      await updateIdea(q, id, patch);
      await logActivity(q, by, patch.status ? 'status' : 'update', 'ideas', `updated the idea ${await titleOf(q, 'ideas', id)}`, 'idea', id);
      return null;
    }

    // ---------- comments ----------
    case 'comment.create': {
      const id = uuid(a.id); const body = need(a.body, 'A comment', 4000);
      const target_type = oneOf(a.target_type, ['beat', 'file', 'post', 'idea', 'release', 'task'] as const, 'target');
      const at = a.at_seconds === null || a.at_seconds === undefined ? null : Math.max(0, Number(a.at_seconds) || 0);
      await createComment(q, { id, target_type, target_id: uuid(a.target_id), parent_id: optUuid(a.parent_id), body, at_seconds: at, file_id: optUuid(a.file_id) }, by);
      const section: Section = target_type === 'idea' ? 'ideas' : target_type === 'release' ? 'releases' : target_type === 'task' ? 'tracker' : 'beats';
      await logActivity(q, by, 'comment', section, `commented: ${body.slice(0, 120)}`, target_type, uuid(a.target_id));
      return { id };
    }

    // ---------- settings ----------
    case 'settings.platforms': {
      const list: PlatformDef[] = (Array.isArray(a.platforms) ? a.platforms : []).slice(0, 20).map((p: any) => ({
        id: need(p?.id, 'A platform id', 40).toLowerCase().replace(/[^a-z0-9_]+/g, '_'), label: need(p?.label, 'A platform name', 60), aspect: oneOf(p?.aspect, ['16:9', '9:16'] as const, 'aspect'),
      }));
      if (!list.length || new Set(list.map((p) => p.id)).size !== list.length) throw new HttpError(400, 'Each platform needs its own name.');
      await setSetting(q, 'platforms', list, by);
      await logActivity(q, by, 'update', 'post', `changed the platform list`, null, null);
      return null;
    }

    // ---------- trash ----------
    case 'trash.delete': {
      if (!isTrashKind(a.kind)) throw new HttpError(400, 'Bad kind.');
      const id = uuid(a.id);
      const beatId = a.kind === 'post' ? (await getPost(q, id)).beat_id : null;
      const title = await softDelete(q, a.kind, id);
      if (beatId) await pipe.onPostsChanged(q, beatId, by);
      await logActivity(q, by, 'delete', SECTION_OF[a.kind as TrashKind], `moved ${title} to Trash`, a.kind, id);
      return null;
    }
    case 'trash.restore': {
      if (!isTrashKind(a.kind)) throw new HttpError(400, 'Bad kind.');
      const id = uuid(a.id);
      const title = await restore(q, a.kind, id);
      if (a.kind === 'post') await pipe.onPostsChanged(q, (await getPost(q, id)).beat_id, by);
      await logActivity(q, by, 'restore', SECTION_OF[a.kind as TrashKind], `restored ${title}`, a.kind, id);
      return null;
    }
    case 'trash.purge': {
      if (!isTrashKind(a.kind)) throw new HttpError(400, 'Bad kind.');
      ctx.remove.push(...await purge(q, a.kind, uuid(a.id)));
      await logActivity(q, by, 'delete', 'trash', `deleted a ${a.kind} for good`, null, null);
      return null;
    }
    case 'trash.empty': {
      const r = await purgeExpired(q, true);
      ctx.remove.push(...r.paths);
      await logActivity(q, by, 'delete', 'trash', `emptied Trash (${r.count} item${r.count === 1 ? '' : 's'})`, null, null);
      return null;
    }
    default:
      throw new HttpError(400, 'Unknown action.');
  }
}

/** "seen" is not a change to the work: no activity row, safe to repeat. */
export const seen = (q: Q, by: Role, section: unknown) => markSeen(q, by, str(section, 40));
