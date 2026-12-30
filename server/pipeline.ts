/** The pipeline rules from shared/pipeline.ts, applied to the database inside the caller's transaction. */
import { nextStatus, reviewerFor, reviewTaskKey, visualsTaskKey, ORDER } from '../shared/pipeline';
import { statusLabel } from '../shared/brand';
import type { Beat, BeatStatus, Role } from '../shared/types';
import { logActivity } from './db/activity';
import { getBeat, markChangesRequested, setBeatStatus, setClaim } from './db/beats';
import { currentVisuals } from './db/files';
import type { Q } from './db/index';
import { createComment, getPlatforms } from './db/misc';
import { ensurePosts, postsForBeat } from './db/posts';
import { assignAutoTask, closeAutoTask, openAutoTask } from './db/tasks';

export async function onBeatCreated(q: Q, beat: { id: string; title: string }, by: Role) {
  // Nobody is pre-assigned: the task waits in the queue until one of the two claims the beat.
  await openAutoTask(q, visualsTaskKey(beat.id), `Make visuals for ${beat.title}`, beat.id, null, 'todo', by);
}

export async function claim(q: Q, id: string, by: Role) {
  const b = await getBeat(q, id, true);
  await setClaim(q, id, by);
  const ns = nextStatus(b.status, { type: 'claim' });
  if (ns) await setBeatStatus(q, id, ns);
  await assignAutoTask(q, visualsTaskKey(id), by, 'doing');
  await logActivity(q, by, 'claim', 'queue', `claimed ${b.title} for visuals`, 'beat', id);
}

export async function unclaim(q: Q, id: string, by: Role) {
  const b = await getBeat(q, id, true);
  await setClaim(q, id, null);
  const ns = nextStatus(b.status, { type: 'unclaim' });
  if (ns) await setBeatStatus(q, id, ns);
  await assignAutoTask(q, visualsTaskKey(id), null, 'todo');
  await logActivity(q, by, 'claim', 'queue', `put ${b.title} back in the queue`, 'beat', id);
}

/** A 16:9 or 9:16 visual finished uploading. With both in place the beat is ready for review. */
export async function onVisualUploaded(q: Q, beatId: string, by: Role) {
  const b = await getBeat(q, beatId, true);
  const v = await currentVisuals(q, beatId);
  const ns = nextStatus(b.status, { type: 'visual_uploaded', has16x9: !!v.v16x9, has9x16: !!v.v9x16 });
  if (!b.claimed_by) await setClaim(q, beatId, by);
  if (ns !== 'visuals_ready') {
    // first visual on an unclaimed beat: it is in progress now
    if (b.status === 'uploaded') { await setBeatStatus(q, beatId, 'in_visuals'); await assignAutoTask(q, visualsTaskKey(beatId), b.claimed_by ?? by, 'doing'); }
    return;
  }
  await setBeatStatus(q, beatId, 'visuals_ready');
  await closeAutoTask(q, visualsTaskKey(beatId));
  await openAutoTask(q, reviewTaskKey(beatId), `Review visuals for ${b.title}`, beatId, reviewerFor(by), 'todo', by);
  await logActivity(q, by, 'status', 'queue', `delivered both visuals for ${b.title}`, 'beat', beatId, { status: 'visuals_ready' });
}

export async function approve(q: Q, id: string, by: Role) {
  const b = await getBeat(q, id, true);
  const ns = nextStatus(b.status, { type: 'approve' });
  if (ns) await setBeatStatus(q, id, ns);
  await closeAutoTask(q, visualsTaskKey(id));
  await closeAutoTask(q, reviewTaskKey(id));
  const made = await ensurePosts(q, b, await getPlatforms(q), await currentVisuals(q, id), by);
  await logActivity(q, by, 'status', 'post', `approved the visuals for ${b.title}`, 'beat', id, { status: 'approved', posts: made });
}

export async function requestChanges(q: Q, id: string, note: string, by: Role) {
  const b = await getBeat(q, id, true);
  const ns = nextStatus(b.status, { type: 'request_changes' });
  if (ns) await setBeatStatus(q, id, ns);
  await markChangesRequested(q, id, note);
  if (note.trim()) await createComment(q, { target_type: 'beat', target_id: id, body: `Changes requested: ${note.trim()}` }, by);
  await closeAutoTask(q, reviewTaskKey(id));
  const maker: Role | null = b.claimed_by;
  await openAutoTask(q, visualsTaskKey(id), `Make visuals for ${b.title}`, id, maker, maker ? 'doing' : 'todo', by);
  await logActivity(q, by, 'status', 'queue', `asked for changes on ${b.title}`, 'beat', id, { status: 'in_visuals' });
}

/** A post was dated, posted, skipped, un-posted or removed. */
export async function onPostsChanged(q: Q, beatId: string, by: Role) {
  const b = await getBeat(q, beatId, true).catch(() => null);
  if (!b) return;
  const posts = await postsForBeat(q, beatId);
  const ns = nextStatus(b.status, { type: 'posts_changed', posts });
  if (!ns) return;
  await setBeatStatus(q, beatId, ns);
  if (ns === 'posted') await logActivity(q, by, 'status', 'post', `${b.title} is posted everywhere`, 'beat', beatId, { status: 'posted' });
}

/** Either person can move a beat by hand. The tasks follow the new status. */
export async function setStatusManually(q: Q, id: string, status: BeatStatus, by: Role) {
  const b: Beat = await getBeat(q, id, true);
  if (b.status === status) return;
  await setBeatStatus(q, id, status);
  const i = ORDER.indexOf(status);
  if (i < 2) {
    await closeAutoTask(q, reviewTaskKey(id));
    const maker = status === 'uploaded' ? null : b.claimed_by;
    if (status === 'uploaded') await setClaim(q, id, null);
    await openAutoTask(q, visualsTaskKey(id), `Make visuals for ${b.title}`, id, maker, maker ? 'doing' : 'todo', by);
  } else {
    await closeAutoTask(q, visualsTaskKey(id));
    if (i === 2) {
      const v = await currentVisuals(q, id);
      await openAutoTask(q, reviewTaskKey(id), `Review visuals for ${b.title}`, id, reviewerFor(v.lastBy ?? by), 'todo', by);
    } else {
      await closeAutoTask(q, reviewTaskKey(id));
      await ensurePosts(q, b, await getPlatforms(q), await currentVisuals(q, id), by);
    }
  }
  await logActivity(q, by, 'status', 'beats', `moved ${b.title} to ${statusLabel(status)}`, 'beat', id, { status, manual: true });
}
