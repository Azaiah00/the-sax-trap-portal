/** What the screens work out from a state snapshot, and the tempo estimate. No browser, no database. */
import { describe, expect, it } from 'vitest';
import { captionFor, fmtSpan, needs, queueBuckets, stillToPost, turnaround, unread, waitingLine, workLog } from '../src/lib/derive';
import { peaksFrom, tempoOf } from '../src/lib/media';
import type { Beat, Post, Role, State } from '../shared/types';

const NOW = new Date(2026, 5, 10, 12, 0, 0).getTime();
const H = 3600_000;

const beat = (id: string, p: Partial<Beat> = {}): Beat => ({
  id, title: `Beat ${id}`, slug: id, status: 'uploaded', bpm: 120, musical_key: null, genres: [], moods: [], vibe: '', notes: '', caption: '', hashtags: '',
  release_id: null, release_sort: 0, release_date: null, cover_file_id: null, claimed_by: null, claimed_at: null, visuals_ready_at: null, approved_at: null,
  changes_requested_at: null, changes_note: '', created_by: 'fred', created_at: NOW - 10 * H, updated_at: NOW, deleted_at: null, ...p,
});
const post = (id: string, beat_id: string, p: Partial<Post> = {}): Post => ({ id, beat_id, platform: 'youtube', status: 'draft', caption: '', hashtags: '', scheduled_for: null, posted_at: null, posted_by: null, url: null, ...p } as Post);
const state = (me: Role, p: Partial<State>): State => ({
  me, beats: [], files: [], posts: [], tasks: [], activity: [], seen: {}, links: [], releases: [], ideas: [], comments: [],
  platforms: [{ id: 'youtube', label: 'YouTube', aspect: '16:9' }, { id: 'tiktok', label: 'TikTok', aspect: '9:16' }], ...p,
} as unknown as State);

describe('needs: one list for two equal partners', () => {
  const beats = [
    beat('a'),
    beat('b', { status: 'in_visuals', claimed_by: 'azaiah' }),
    beat('c', { status: 'in_visuals', claimed_by: 'azaiah', changes_requested_at: NOW - H, changes_note: 'Slow the pan' }),
    beat('d', { status: 'visuals_ready', claimed_by: 'azaiah' }),
    beat('e', { status: 'approved' }),
    beat('f', { status: 'scheduled' }),
    beat('g', { status: 'posted' }),
  ];
  const tasks = [{ id: 't1', auto_key: 'review:d', status: 'todo', assignee: 'fred' }];
  const posts = [post('p1', 'f', { status: 'scheduled', scheduled_for: NOW - H }), post('p2', 'f', { platform: 'tiktok', status: 'scheduled', scheduled_for: NOW + 30 * H }), post('p3', 'f', { status: 'skipped', scheduled_for: NOW - H })];
  const forFred = needs(state('fred', { beats, tasks, posts } as any), NOW);
  const forAz = needs(state('azaiah', { beats, tasks, posts } as any), NOW);

  it('both partners get the same items', () => {
    expect(forFred.map((n) => n.key).sort()).toEqual(forAz.map((n) => n.key).sort());
    expect(forFred.map((n) => n.kind).sort()).toEqual(['changes', 'dates', 'due', 'making', 'review', 'visuals']);
  });
  it('an unclaimed beat is open to either of them', () => {
    expect(forFred.find((n) => n.kind === 'visuals')).toMatchObject({ who: null, label: 'Needs visuals' });
  });
  it('a review goes to whoever the review task names; changes go back to whoever claimed the beat', () => {
    expect(forFred.find((n) => n.kind === 'review')!.who).toBe('fred');
    expect(forFred.find((n) => n.kind === 'changes')).toMatchObject({ who: 'azaiah', detail: 'Slow the pan' });
  });
  it('an overdue post is flagged, a skipped or far-off one is not, and a posted beat asks for nothing', () => {
    const due = forFred.filter((n) => n.kind === 'due');
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({ label: 'Post on YouTube now', to: '/post#f' });
    expect(forFred.some((n) => n.beat.id === 'g')).toBe(false);
  });
  it('your own items come first, then open ones, then the other person, with work in progress last', () => {
    expect(forFred[0].kind).toBe('review');
    expect(forAz[0].kind).toBe('changes');
    expect(forFred[forFred.length - 1].kind).toBe('making');
    expect(forAz[forAz.length - 1].kind).toBe('making');
  });
  it('the line under the greeting counts only what you can act on', () => {
    expect(waitingLine(forFred, 'fred')).toBe('1 post is due, 1 visual set needs your review, 1 beat needs visuals and 1 approved beat needs dates.');
    expect(waitingLine(forAz, 'azaiah')).toBe('1 post is due, 1 beat was sent back for changes, 1 beat needs visuals and 1 approved beat needs dates.');
    expect(waitingLine([], 'fred')).toBe('Nothing is waiting. The room is quiet.');
  });
});

describe('queue, posts and captions', () => {
  it('sorts the queue into waiting, in progress and changes, with your own claims first', () => {
    const st = state('fred', { beats: [beat('a', { created_at: 2 }), beat('z', { created_at: 1 }), beat('b', { status: 'in_visuals', claimed_by: 'azaiah', created_at: 1 }), beat('m', { status: 'in_visuals', claimed_by: 'fred', created_at: 2 }), beat('c', { status: 'in_visuals', claimed_by: 'fred', changes_requested_at: 5 })] });
    const q = queueBuckets(st);
    expect(q.waiting.map((b) => b.id)).toEqual(['z', 'a']); // oldest first
    expect(q.progress.map((b) => b.id)).toEqual(['m', 'b']);
    expect(q.changes.map((b) => b.id)).toEqual(['c']);
  });
  it('still to post leaves out posted and skipped platforms', () => {
    const st = state('fred', { posts: [post('1', 'a', { status: 'posted' }), post('2', 'a', { status: 'skipped' }), post('3', 'a'), post('4', 'b')] });
    expect(stillToPost(st, 'a').map((p) => p.id)).toEqual(['3']);
  });
  it('a post uses its own caption and hashtags, or falls back to the beat', () => {
    const b = beat('a', { caption: 'Base caption', hashtags: '#thesaxtrap' });
    expect(captionFor(b)).toBe('Base caption\n\n#thesaxtrap');
    expect(captionFor(b, post('1', 'a', { caption: 'Own words' }))).toBe('Own words\n\n#thesaxtrap');
    expect(captionFor(b, post('1', 'a', { hashtags: '#shorts' }))).toBe('Base caption\n\n#shorts');
    expect(captionFor(beat('x'))).toBe('');
  });
});

describe('tracker numbers', () => {
  const beats = [beat('a', { created_by: 'fred', created_at: NOW - 2 * H, visuals_ready_at: NOW - H, approved_at: NOW - H, status: 'posted' }), beat('b', { created_by: 'azaiah', created_at: NOW - 100 * H })];
  const files = [{ id: 'f1', slot: 'visual_16x9', uploaded_by: 'azaiah', created_at: NOW - H }, { id: 'f2', slot: 'visual_9x16', uploaded_by: 'fred', created_at: NOW - H }, { id: 'f3', slot: 'cover', uploaded_by: 'fred', created_at: NOW - H }];
  const posts = [post('1', 'a', { status: 'posted', posted_by: 'azaiah', posted_at: NOW - H / 2 }), post('2', 'a', { status: 'posted', posted_by: 'fred', posted_at: NOW - 200 * H })];
  const st = state('fred', { beats, files, posts } as any);
  it('the work log credits whoever did each thing, inside the window only', () => {
    const log = workLog(st, NOW - 24 * H, NOW + 1);
    expect([log.fred.uploaded.length, log.fred.visuals.length, log.fred.posted.length]).toEqual([1, 1, 0]);
    expect([log.azaiah.uploaded.length, log.azaiah.visuals.length, log.azaiah.posted.length]).toEqual([0, 1, 1]);
  });
  it('turnaround averages upload to visuals, and approval to the last post', () => {
    const t = turnaround(st);
    expect(t).toMatchObject({ toVisuals: H, toVisualsN: 1, toPosted: H / 2, toPostedN: 1 });
    expect(turnaround(state('fred', {}))).toMatchObject({ toVisuals: null, toPosted: null });
  });
  it('spans read as minutes, hours or days', () => {
    expect([fmtSpan(null), fmtSpan(20_000), fmtSpan(30 * 60_000), fmtSpan(5.5 * H), fmtSpan(30 * H), fmtSpan(72 * H)]).toEqual(['No data yet', '1 min', '30 min', '5.5 h', '30 h', '3.0 days']);
  });
  it('unread counts what the other person did in a section since you last looked', () => {
    const activity = [{ by: 'azaiah', section: 'beats', at: 50 }, { by: 'azaiah', section: 'beats', at: 150 }, { by: 'fred', section: 'beats', at: 200 }, { by: 'azaiah', section: 'links', at: 300 }];
    const s2 = state('fred', { activity, seen: { beats: 100 } } as any);
    expect(unread(s2, 'beats' as any)).toBe(1);
    expect(unread(s2, 'links' as any)).toBe(1);
  });
});

describe('audio helpers', () => {
  const clicks = (bpm: number, seconds: number, rate = 11025) => {
    const d = new Float32Array(rate * seconds), gap = (60 / bpm) * rate;
    for (let k = 0; k * gap < d.length; k++) { const s = Math.round(k * gap); for (let i = 0; i < 400 && s + i < d.length; i++) d[s + i] = Math.sin(i * 0.5) * Math.exp(-i / 80); }
    return { d, rate };
  };
  it.each([92, 120, 140, 150])('estimates %i BPM from a click track', (bpm) => {
    const { d, rate } = clicks(bpm, 20);
    expect(Math.abs(tempoOf(d, rate)! - bpm)).toBeLessThanOrEqual(2);
  });
  it('gives no tempo for silence or a clip under six seconds', () => {
    expect(tempoOf(new Float32Array(11025 * 20), 11025)).toBeNull();
    const { d, rate } = clicks(120, 4);
    expect(tempoOf(d, rate)).toBeNull();
  });
  it('waveform peaks are the asked number of bars, each between 0 and 1', () => {
    const { d } = clicks(120, 10);
    const p = peaksFrom([d], d.length, 180);
    expect(p).toHaveLength(180);
    expect(Math.min(...p)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...p)).toBeLessThanOrEqual(1);
    expect(Math.max(...p)).toBeGreaterThan(0.5);
  });
});
