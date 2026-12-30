/** What the screens show, worked out from one state snapshot. Pure, so it is unit tested. */
import { NAMES } from '../../shared/brand';
import { reviewTaskKey } from '../../shared/pipeline';
import type { Activity, Beat, FileRec, Post, Role, Section, State } from '../../shared/types';

export type NeedKind = 'visuals' | 'changes' | 'making' | 'review' | 'dates' | 'due';
export interface Need { key: string; kind: NeedKind; beat: Beat; label: string; detail: string; who: Role | null; to: string; post?: Post }

export const livePosts = (st: State, beatId: string) => st.posts.filter((p) => p.beat_id === beatId && p.status !== 'skipped');
export const isChanges = (b: Beat) => b.status === 'in_visuals' && !!b.changes_requested_at;
export const endOfToday = (now = Date.now()) => { const d = new Date(now); d.setHours(23, 59, 59, 999); return d.getTime(); };

/** Everything waiting on someone. The same list for both partners; `who` says who has it (null = open to either). */
export function needs(st: State, now = Date.now()): Need[] {
  const out: Need[] = [];
  const due = endOfToday(now);
  for (const b of st.beats) {
    const to = `/beats/${b.id}`;
    if (b.status === 'uploaded') out.push({ key: `v${b.id}`, kind: 'visuals', beat: b, label: 'Needs visuals', detail: 'Nobody has claimed it yet.', who: null, to });
    else if (isChanges(b)) out.push({ key: `c${b.id}`, kind: 'changes', beat: b, label: 'Changes requested', detail: b.changes_note || 'See the note on the beat.', who: b.claimed_by, to });
    else if (b.status === 'in_visuals') out.push({ key: `m${b.id}`, kind: 'making', beat: b, label: 'Visuals in progress', detail: b.claimed_by ? `${NAMES[b.claimed_by]} is on it.` : 'In progress.', who: b.claimed_by, to });
    else if (b.status === 'visuals_ready') {
      const t = st.tasks.find((x) => x.auto_key === reviewTaskKey(b.id) && x.status !== 'done');
      out.push({ key: `r${b.id}`, kind: 'review', beat: b, label: 'Review visuals', detail: 'Both visuals are in. Approve or ask for changes.', who: t?.assignee ?? null, to });
    } else if (b.status === 'approved') out.push({ key: `d${b.id}`, kind: 'dates', beat: b, label: 'Pick post dates', detail: 'Approved, nothing scheduled yet.', who: null, to: `/post#${b.id}` });
    if (b.status === 'approved' || b.status === 'scheduled') {
      for (const p of livePosts(st, b.id)) {
        if (p.status !== 'posted' && p.scheduled_for && p.scheduled_for <= due) {
          const label = st.platforms.find((x) => x.id === p.platform)?.label || p.platform;
          out.push({ key: `p${p.id}`, kind: 'due', beat: b, post: p, label: p.scheduled_for < now ? `Post on ${label} now` : `Post on ${label} today`, detail: 'Scheduled and not marked posted.', who: null, to: `/post#${b.id}` });
        }
      }
    }
  }
  const rank = (n: Need) => (n.kind === 'making' ? 3 : n.who === st.me ? 0 : n.who === null ? 1 : 2);
  const order: NeedKind[] = ['due', 'review', 'changes', 'visuals', 'dates', 'making'];
  return out.sort((a, b) => rank(a) - rank(b) || order.indexOf(a.kind) - order.indexOf(b.kind) || b.beat.created_at - a.beat.created_at);
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The single line under the greeting. */
export function waitingLine(list: Need[], me: Role): string {
  const mine = list.filter((n) => n.kind !== 'making' && (n.who === null || n.who === me));
  const c = (k: NeedKind) => mine.filter((n) => n.kind === k).length;
  const parts: string[] = [];
  if (c('due')) parts.push(`${plural(c('due'), 'post is', 'posts are')} due`);
  if (c('review')) parts.push(`${plural(c('review'), 'visual set needs', 'visual sets need')} your review`);
  if (c('changes')) parts.push(`${plural(c('changes'), 'beat was', 'beats were')} sent back for changes`);
  if (c('visuals')) parts.push(`${plural(c('visuals'), 'beat needs', 'beats need')} visuals`);
  if (c('dates')) parts.push(`${plural(c('dates'), 'approved beat needs', 'approved beats need')} dates`);
  if (!parts.length) return 'Nothing is waiting. The room is quiet.';
  const s = parts.length === 1 ? parts[0] : parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1];
  return s.charAt(0).toUpperCase() + s.slice(1) + '.';
}

export function queueBuckets(st: State) {
  const mineFirst = (a: Beat, b: Beat) => Number(b.claimed_by === st.me) - Number(a.claimed_by === st.me) || a.created_at - b.created_at;
  return {
    waiting: st.beats.filter((b) => b.status === 'uploaded').sort((a, b) => a.created_at - b.created_at),
    progress: st.beats.filter((b) => b.status === 'in_visuals' && !isChanges(b)).sort(mineFirst),
    changes: st.beats.filter(isChanges).sort(mineFirst),
  };
}

/** Platforms a beat still has to be posted on. */
export const stillToPost = (st: State, beatId: string) => livePosts(st, beatId).filter((p) => p.status !== 'posted');

export interface Tally { uploaded: Beat[]; visuals: FileRec[]; posted: Post[] }
/** The work log: who did what between two times. */
export function workLog(st: State, from: number, to: number): Record<Role, Tally> {
  const inR = (t?: number | null) => t != null && t >= from && t < to;
  const mk = (r: Role): Tally => ({
    uploaded: st.beats.filter((b) => b.created_by === r && inR(b.created_at)),
    visuals: st.files.filter((f) => f.uploaded_by === r && (f.slot === 'visual_16x9' || f.slot === 'visual_9x16') && inR(f.created_at)),
    posted: st.posts.filter((p) => p.posted_by === r && p.status === 'posted' && inR(p.posted_at)),
  });
  return { fred: mk('fred'), azaiah: mk('azaiah') };
}

export function turnaround(st: State) {
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const toVisuals = st.beats.filter((b) => b.visuals_ready_at).map((b) => b.visuals_ready_at! - b.created_at).filter((x) => x >= 0);
  const toPosted: number[] = [];
  for (const b of st.beats) {
    if (b.status !== 'posted' || !b.approved_at) continue;
    const last = Math.max(0, ...st.posts.filter((p) => p.beat_id === b.id && p.posted_at).map((p) => p.posted_at!));
    if (last >= b.approved_at) toPosted.push(last - b.approved_at);
  }
  return { toVisuals: avg(toVisuals), toVisualsN: toVisuals.length, toPosted: avg(toPosted), toPostedN: toPosted.length };
}
export function fmtSpan(ms: number | null) {
  if (ms == null) return 'No data yet';
  const h = ms / 3600000;
  if (h < 1) return `${Math.max(1, Math.round(ms / 60000))} min`;
  if (h < 48) return `${h.toFixed(h < 10 ? 1 : 0)} h`;
  return `${(h / 24).toFixed(1)} days`;
}

/** Things the other person did in a section since you last opened it. */
export function unread(st: State, section: Section): number {
  const since = st.seen[section] || 0;
  return st.activity.filter((a) => a.by !== st.me && a.section === section && a.at > since).length;
}
export const activityFor = (list: Activity[], beatId: string) => list.filter((a) => a.ref_id === beatId || (a.meta as any)?.beat_id === beatId);

/** Caption shown for a post: its own override, or the beat's base caption. */
export function captionFor(beat: Beat, post?: Post | null) {
  const body = (post?.caption || beat.caption || '').trim();
  const tags = (post?.hashtags || beat.hashtags || '').trim();
  return [body, tags].filter(Boolean).join('\n\n');
}
