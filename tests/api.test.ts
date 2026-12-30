/** The API and the database rules, run against PGlite with the real migrations. */
import { beforeAll, describe, expect, test } from 'vitest';
import { signToken } from '../server/auth';
import { id, makeApp } from './helpers';

let app: Awaited<ReturnType<typeof makeApp>>;
let fred: string, az: string;
beforeAll(async () => { app = await makeApp(); fred = await app.login('fred'); az = await app.login('azaiah'); });

const beat = async (token: string, title: string, extra: Record<string, unknown> = {}) => {
  const bid = id();
  const r = await app.op(token, 'beat.create', { id: bid, title, ...extra });
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  return bid;
};
const find = async (bid: string) => (await app.state(fred)).beats.find((b) => b.id === bid)!;
const tasksFor = async (bid: string) => (await app.state(fred)).tasks.filter((t) => t.beat_id === bid);

describe('sign in', () => {
  test('every route except sign-in and health needs a token', async () => {
    for (const [m, p] of [['GET', '/state'], ['GET', '/trash'], ['POST', '/op'], ['POST', '/files'], ['POST', '/seen'], ['GET', `/files/${id()}/url`], ['POST', `/files/${id()}/complete`]]) {
      const r = await app.call(m, p, undefined, m === 'POST' ? {} : undefined);
      expect(r.status, `${m} ${p}`).toBe(401);
      expect(r.data.code).toBe('auth');
    }
    expect((await app.call('GET', '/health')).status).toBe(200);
  });
  test('each PIN signs its own person in, and the state says who you are', async () => {
    expect((await app.state(fred)).me).toBe('fred');
    expect((await app.state(az)).me).toBe('azaiah');
  });
  test('an expired token gets a clear "enter your PIN again"', async () => {
    const old = await signToken('fred', app.env.AUTH_SECRET, Date.now() - 10_000, 5_000);
    const r = await app.call('GET', '/state', old.token);
    expect(r.status).toBe(401);
    expect(r.data).toEqual({ error: 'Please enter your PIN again.', code: 'expired' });
  });
  test('a token signed with another secret is refused', async () => {
    const other = await signToken('fred', 'some-other-secret-some-other-secret');
    expect((await app.call('GET', '/state', other.token)).status).toBe(401);
  });
  test('wrong PINs are counted per address and locked after eight tries', async () => {
    const h = { 'x-forwarded-for': '203.0.113.9' };
    for (let i = 0; i < 8; i++) {
      const r = await app.call('POST', '/auth', undefined, { pin: '9999' }, h);
      expect(r.status).toBe(401);
      expect(r.data.code).toBe('bad_pin');
    }
    const locked = await app.call('POST', '/auth', undefined, { pin: '1111' }, h);
    expect(locked.status).toBe(429);
    expect(locked.data.error).toMatch(/Wait \d+ minute/);
    // another address is not affected, and a good PIN clears its own counter
    expect((await app.call('POST', '/auth', undefined, { pin: '1111' }, { 'x-forwarded-for': '203.0.113.10' })).status).toBe(200);
  });
});

describe('the beat pipeline', () => {
  let bid: string;
  test('a new beat is uploaded, with an unassigned "make visuals" task', async () => {
    bid = await beat(fred, 'Night Shift', { bpm: 140, musical_key: 'F minor', moods: ['dark', 'smooth'], vibe: 'Red room, slow pan' });
    const b = await find(bid);
    expect(b).toMatchObject({ status: 'uploaded', bpm: 140, musical_key: 'F minor', moods: ['dark', 'smooth'], created_by: 'fred', slug: 'night-shift', claimed_by: null });
    const t = await tasksFor(bid);
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ title: 'Make visuals for Night Shift', auto_key: `visuals:${bid}`, assignee: null, status: 'todo' });
  });
  test('claiming moves it into visuals and gives the task to whoever claimed', async () => {
    expect((await app.op(az, 'beat.claim', { id: bid })).status).toBe(200);
    expect(await find(bid)).toMatchObject({ status: 'in_visuals', claimed_by: 'azaiah' });
    expect((await tasksFor(bid))[0]).toMatchObject({ assignee: 'azaiah', status: 'doing' });
  });
  test('one visual is not enough; both make it ready and open a review for the other person', async () => {
    const wide = await app.upload(az, bid, 'visual_16x9', 'night-shift-16x9.mp4', 5000, { width: 1920, height: 1080, aspect: '16:9', duration_s: 12.5 });
    expect(wide.complete.status).toBe(200);
    expect((await find(bid)).status).toBe('in_visuals');
    await app.upload(az, bid, 'visual_9x16', 'night-shift-9x16.mp4', 4000, { width: 1080, height: 1920, aspect: '9:16' });
    const b = await find(bid);
    expect(b.status).toBe('visuals_ready');
    expect(b.visuals_ready_at).toBeGreaterThan(0);
    const t = await tasksFor(bid);
    expect(t.find((x) => x.auto_key === `visuals:${bid}`)).toMatchObject({ status: 'done' });
    expect(t.find((x) => x.auto_key === `review:${bid}`)).toMatchObject({ status: 'todo', assignee: 'fred', title: 'Review visuals for Night Shift' });
  });
  test('asking for changes sends it back, reopens the visuals task and leaves a comment', async () => {
    expect((await app.op(fred, 'beat.changes', { id: bid, note: '  ' })).status).toBe(400);
    expect((await app.op(fred, 'beat.changes', { id: bid, note: 'Slow the pan at the drop' })).status).toBe(200);
    const s = await app.state(fred);
    const b = s.beats.find((x) => x.id === bid)!;
    expect(b.status).toBe('in_visuals');
    expect(b.changes_note).toBe('Slow the pan at the drop');
    expect(b.changes_requested_at).toBeGreaterThan(0);
    expect(s.tasks.find((x) => x.auto_key === `visuals:${bid}`)).toMatchObject({ status: 'doing', assignee: 'azaiah' });
    expect(s.tasks.find((x) => x.auto_key === `review:${bid}`)).toMatchObject({ status: 'done' });
    expect(s.comments.some((c) => c.target_id === bid && c.body === 'Changes requested: Slow the pan at the drop' && c.created_by === 'fred')).toBe(true);
  });
  test('a new upload into a filled slot becomes version 2; the old one stays downloadable but is not current', async () => {
    const v2 = await app.upload(az, bid, 'visual_16x9', 'night-shift-16x9-v2.mp4', 6000);
    const s = await app.state(fred);
    const wide = s.files.filter((f) => f.owner_id === bid && f.slot === 'visual_16x9').sort((a, b) => a.version - b.version);
    expect(wide.map((f) => [f.version, f.is_current])).toEqual([[1, false], [2, true]]);
    expect(wide[1].id).toBe(v2.id);
    expect((await app.call('GET', `/files/${wide[0].id}/url`, fred)).status).toBe(200);
    const b = s.beats.find((x) => x.id === bid)!;
    expect(b.status).toBe('visuals_ready');
    expect(b.changes_requested_at).toBeNull();
    expect(s.tasks.find((x) => x.auto_key === `review:${bid}`)).toMatchObject({ status: 'todo', assignee: 'fred' });
  });
  test('approving creates one planned post per platform, pointed at the visual with the matching aspect', async () => {
    expect((await app.op(fred, 'beat.approve', { id: bid })).status).toBe(200);
    const s = await app.state(fred);
    expect(s.beats.find((x) => x.id === bid)!.status).toBe('approved');
    const posts = s.posts.filter((p) => p.beat_id === bid);
    expect(posts.map((p) => p.platform).sort()).toEqual(s.platforms.map((p) => p.id).sort());
    expect(posts).toHaveLength(6);
    for (const p of posts) {
      const want = s.platforms.find((x) => x.id === p.platform)!.aspect === '16:9' ? 'visual_16x9' : 'visual_9x16';
      const f = s.files.find((x) => x.id === p.file_id)!;
      expect(f.slot, p.platform).toBe(want);
      expect(f.is_current).toBe(true);
      expect(p.status).toBe('planned');
    }
    expect(s.tasks.find((x) => x.auto_key === `review:${bid}`)!.status).toBe('done');
    // approving again does not double the posts
    await app.op(fred, 'beat.approve', { id: bid });
    expect((await app.state(fred)).posts.filter((p) => p.beat_id === bid)).toHaveLength(6);
  });
  test('giving any post a date schedules the beat; taking it away steps back', async () => {
    const posts = (await app.state(fred)).posts.filter((p) => p.beat_id === bid);
    const when = Date.now() + 86400000;
    await app.op(az, 'post.update', { id: posts[0].id, patch: { scheduled_for: when } });
    let s = await app.state(fred);
    expect(s.posts.find((p) => p.id === posts[0].id)).toMatchObject({ status: 'scheduled', scheduled_for: when });
    expect(s.beats.find((x) => x.id === bid)!.status).toBe('scheduled');
    await app.op(az, 'post.update', { id: posts[0].id, patch: { scheduled_for: null } });
    s = await app.state(fred);
    expect(s.beats.find((x) => x.id === bid)!.status).toBe('approved');
    await app.op(az, 'post.update', { id: posts[0].id, patch: { scheduled_for: when } });
  });
  test('when every post that is not skipped is posted, the beat is posted', async () => {
    const posts = (await app.state(fred)).posts.filter((p) => p.beat_id === bid);
    expect((await app.op(fred, 'post.posted', { id: posts[0].id, url: 'javascript:alert(1)' })).status).toBe(400);
    await app.op(fred, 'post.update', { id: posts[5].id, patch: { status: 'skipped' } });
    for (const p of posts.slice(0, 4)) expect((await app.op(fred, 'post.posted', { id: p.id, url: 'youtube.com/watch?v=abc' })).status).toBe(200);
    expect((await find(bid)).status).toBe('scheduled');
    await app.op(az, 'post.posted', { id: posts[4].id, url: '' });
    const s = await app.state(fred);
    expect(s.beats.find((x) => x.id === bid)!.status).toBe('posted');
    const p0 = s.posts.find((p) => p.id === posts[0].id)!;
    expect(p0).toMatchObject({ status: 'posted', posted_url: 'https://youtube.com/watch?v=abc', posted_by: 'fred' });
    expect(p0.posted_at).toBeGreaterThan(0);
    // un-posting one steps the beat back
    await app.op(fred, 'post.unpost', { id: posts[4].id });
    expect((await find(bid)).status).toBe('scheduled');
  });
});

describe('manual moves', () => {
  test('either person can move a beat by hand and the portal does not fight it', async () => {
    const bid = await beat(az, 'Manual One');
    await app.upload(fred, bid, 'visual_16x9', 'a.mp4');
    await app.upload(fred, bid, 'visual_9x16', 'b.mp4');
    expect((await find(bid)).status).toBe('visuals_ready');
    // the review went to the person who did not deliver
    expect((await tasksFor(bid)).find((t) => t.auto_key === `review:${bid}`)!.assignee).toBe('azaiah');
    expect((await app.op(az, 'beat.status', { id: bid, status: 'in_visuals' })).status).toBe(200);
    expect((await find(bid)).status).toBe('in_visuals');
    // unrelated edits and non-visual uploads do not push it forward again
    await app.op(fred, 'beat.update', { id: bid, patch: { vibe: 'new note', bpm: 92 } });
    await app.upload(fred, bid, 'reference', 'ref.png');
    expect(await find(bid)).toMatchObject({ status: 'in_visuals', vibe: 'new note', bpm: 92 });
    const t = await tasksFor(bid);
    expect(t.find((x) => x.auto_key === `visuals:${bid}`)!.status).not.toBe('done');
    expect(t.find((x) => x.auto_key === `review:${bid}`)!.status).toBe('done');
    // jumping straight to approved by hand creates the posts too
    await app.op(az, 'beat.status', { id: bid, status: 'approved' });
    const s = await app.state(az);
    expect(s.beats.find((x) => x.id === bid)!.status).toBe('approved');
    expect(s.posts.filter((p) => p.beat_id === bid)).toHaveLength(6);
    expect((await app.op(az, 'beat.status', { id: bid, status: 'nonsense' })).status).toBe(400);
  });
  test('an unclaimed beat is claimed by whoever uploads the first visual', async () => {
    const bid = await beat(fred, 'Self Serve');
    await app.upload(fred, bid, 'visual_9x16', 'tall.mp4');
    expect(await find(bid)).toMatchObject({ status: 'in_visuals', claimed_by: 'fred' });
  });
  test('renaming a beat renames its automatic tasks and keeps slugs unique', async () => {
    const a = await beat(fred, 'Same Name'); const b = await beat(fred, 'Same Name');
    expect((await find(a)).slug).toBe('same-name');
    expect((await find(b)).slug).toBe('same-name-2');
    await app.op(fred, 'beat.update', { id: b, patch: { title: 'Other Name' } });
    expect((await tasksFor(b))[0].title).toBe('Make visuals for Other Name');
    expect((await app.op(fred, 'beat.update', { id: b, patch: { bpm: 5000 } })).status).toBe(400);
    expect((await app.op(fred, 'beat.create', { id: id(), title: '   ' })).status).toBe(400);
  });
});

describe('op ids make writes idempotent', () => {
  test('the same op sent twice writes once', async () => {
    const opId = id(); const bid = id();
    const a = await app.op(fred, 'beat.create', { id: bid, title: 'Sent Twice' }, opId);
    const b = await app.op(fred, 'beat.create', { id: bid, title: 'Sent Twice' }, opId);
    expect(a.data).toMatchObject({ ok: true, duplicate: false });
    expect(b.data).toMatchObject({ ok: true, duplicate: true });
    const s = await app.state(fred);
    expect(s.beats.filter((x) => x.title === 'Sent Twice')).toHaveLength(1);
    expect(s.activity.filter((x) => x.text === 'added the beat Sent Twice')).toHaveLength(1);
    expect(s.tasks.filter((t) => t.beat_id === bid)).toHaveLength(1);
  });
  test('a retried comment or "mark posted" is not doubled', async () => {
    const bid = await beat(fred, 'Retry Me'); const opId = id(); const cid = id();
    for (let i = 0; i < 3; i++) await app.op(az, 'comment.create', { id: cid, target_type: 'beat', target_id: bid, body: 'the drop', at_seconds: 42 }, opId);
    const s = await app.state(fred);
    expect(s.comments.filter((c) => c.target_id === bid)).toEqual([expect.objectContaining({ body: 'the drop', at_seconds: 42, created_by: 'azaiah' })]);
  });
  test('a failed op rolls back everything, including its op id', async () => {
    const opId = id();
    const bad = await app.op(fred, 'beat.claim', { id: id() }, opId);
    expect(bad.status).toBe(404);
    const rows = await app.db.query(`select 1 from saxtrap.ops_seen where id = $1::text`, [opId]);
    expect(rows).toHaveLength(0);
  });
  test('every write leaves exactly one activity line under the right name', async () => {
    const before = (await app.state(fred)).activity.length;
    await app.op(az, 'idea.create', { id: id(), title: 'Neon tunnel loop' });
    const s = await app.state(fred);
    expect(s.activity.length).toBe(before + 1);
    expect(s.activity[0]).toMatchObject({ by: 'azaiah', type: 'create', section: 'ideas', text: 'dropped the idea Neon tunnel loop' });
  });
});

describe('files', () => {
  test('paths are built by the server from ids and a sanitised name, never from the request', async () => {
    const bid = await beat(fred, 'Path Check');
    const fid = id();
    const r = await app.call('POST', '/files', fred, { id: fid, owner_type: 'beat', owner_id: bid, slot: 'beat_audio', name: '../../secret/My Beat #1.WAV', size: 10, mime: 'audio/wav', storage_path: 'other-bucket/evil', path: 'evil' });
    expect(r.status).toBe(200);
    expect(r.data.upload.metadata.objectName).toBe(`beats/${bid}/beat_audio/${fid}-My-Beat-1.wav`);
    expect(r.data.upload.chunkSize).toBe(6 * 1024 * 1024);
    expect(r.data.file.name).toBe('My Beat #1.WAV');
    expect(JSON.stringify(r.data.file)).not.toMatch(/storage_path|beats\//);
    // asking again for the same pending file hands back a fresh token for the same object
    const again = await app.call('POST', '/files', fred, { id: fid, owner_type: 'beat', owner_id: bid, slot: 'beat_audio', name: 'x.wav', size: 10 });
    expect(again.data.upload.metadata.objectName).toBe(`beats/${bid}/beat_audio/${fid}-My-Beat-1.wav`);
  });
  test('a file is complete only when the stored object exists and its size matches', async () => {
    const bid = await beat(fred, 'Size Check'); const fid = id();
    const c = await app.call('POST', '/files', fred, { id: fid, owner_type: 'beat', owner_id: bid, slot: 'beat_audio', name: 'a.wav', size: 1000 });
    expect((await app.call('POST', `/files/${fid}/complete`, fred, { opId: id() })).data.code).toBe('not_uploaded');
    app.objects.set(c.data.upload.metadata.objectName, 999);
    expect((await app.call('POST', `/files/${fid}/complete`, fred, { opId: id() })).data.code).toBe('size_mismatch');
    expect((await app.state(fred)).files.some((f) => f.id === fid)).toBe(false); // pending files are not listed
    app.objects.set(c.data.upload.metadata.objectName, 1000);
    const done = await app.call('POST', `/files/${fid}/complete`, fred, { opId: id(), meta: { duration_s: 180.5, peaks: [0, 0.5, 1, 7], thumb: btoa('jpegbytes') } });
    expect(done.status).toBe(200);
    expect(done.data.file).toMatchObject({ upload_state: 'complete', version: 1, is_current: true, duration_s: 180.5, peaks: [0, 0.5, 1, 1], has_thumb: true });
    expect(app.objects.has(`thumbs/${fid}.jpg`)).toBe(true);
    // completing twice is harmless
    expect((await app.call('POST', `/files/${fid}/complete`, fred, { opId: id() })).data.duplicate).toBe(true);
  });
  test('bad uploads are refused: type, size, slot, owner', async () => {
    const bid = await beat(fred, 'Refusals');
    const base = { owner_type: 'beat', owner_id: bid, slot: 'other', name: 'a.wav', size: 10 };
    expect((await app.call('POST', '/files', fred, { ...base, id: id(), name: 'virus.exe' })).status).toBe(415);
    expect((await app.call('POST', '/files', fred, { ...base, id: id(), size: 6 * 1024 ** 3 })).status).toBe(413);
    expect((await app.call('POST', '/files', fred, { ...base, id: id(), size: 0 })).status).toBe(400);
    expect((await app.call('POST', '/files', fred, { ...base, id: id(), slot: 'nope' })).status).toBe(400);
    expect((await app.call('POST', '/files', fred, { ...base, id: id(), owner_id: id() })).status).toBe(404);
    expect((await app.call('POST', '/files', fred, { ...base, id: id(), owner_type: 'members' })).status).toBe(400);
    expect((await app.call('POST', '/files', fred, { ...base, id: 'not-a-uuid' })).status).toBe(400);
  });
  test('download links are signed for ten minutes, with the real name when saving', async () => {
    const bid = await beat(fred, 'Signed'); const up = await app.upload(fred, bid, 'beat_audio', 'Signed Beat.wav');
    const play = await app.call('GET', `/files/${up.id}/url`, az);
    const save = await app.call('GET', `/files/${up.id}/url?download=1`, az);
    expect(play.data.expiresAt - Date.now()).toBeLessThanOrEqual(600_000);
    const [a, b] = app.signed.slice(-2);
    expect(a).toMatchObject({ path: up.path, expiresIn: 600 }); expect(a.downloadName).toBeUndefined();
    expect(b).toMatchObject({ path: up.path, expiresIn: 600, downloadName: 'Signed Beat.wav' });
    expect(save.data.url).toContain('files.test');
  });
  test('a cover upload becomes the beat cover; deleting it falls back to the previous version', async () => {
    const bid = await beat(fred, 'Covered');
    const c1 = await app.upload(fred, bid, 'cover', 'c1.jpg'); const c2 = await app.upload(fred, bid, 'cover', 'c2.jpg');
    expect((await find(bid)).cover_file_id).toBe(c2.id);
    await app.op(fred, 'trash.delete', { kind: 'file', id: c2.id });
    const s = await app.state(fred);
    expect(s.beats.find((b) => b.id === bid)!.cover_file_id).toBe(c1.id);
    expect(s.files.find((f) => f.id === c1.id)!.is_current).toBe(true);
    await app.op(fred, 'trash.restore', { kind: 'file', id: c2.id });
    expect((await find(bid)).cover_file_id).toBe(c2.id);
  });
  test('an old version can be purged by hand, which removes its object; the current one cannot', async () => {
    const bid = await beat(fred, 'Versions');
    const v1 = await app.upload(az, bid, 'visual_16x9', 'v1.mp4', 111); const v2 = await app.upload(az, bid, 'visual_16x9', 'v2.mp4', 222);
    expect((await app.op(az, 'file.purgeVersion', { id: v2.id })).status).toBe(400);
    expect((await app.op(az, 'file.purgeVersion', { id: v1.id })).status).toBe(200);
    expect(app.removed).toContain(v1.path);
    expect(app.objects.has(v1.path!)).toBe(false);
    expect((await app.state(fred)).files.filter((f) => f.owner_id === bid).map((f) => f.id)).toEqual([v2.id]);
  });
  test('storage used counts every stored file, old versions included', async () => {
    const before = (await app.state(fred)).storage.bytes;
    const bid = await beat(fred, 'Meter');
    await app.upload(fred, bid, 'visual_9x16', 'a.mp4', 1_000_000); await app.upload(fred, bid, 'visual_9x16', 'b.mp4', 2_000_000);
    expect((await app.state(fred)).storage.bytes - before).toBe(3_000_000);
  });
});

describe('links, tasks, releases, ideas', () => {
  test('links are validated and normalised, and can be edited and reordered', async () => {
    const a = id(), b = id();
    expect((await app.op(fred, 'link.create', { id: a, category: 'social', platform: 'Instagram', url: 'instagram.com/thesaxtrap', handle: 'thesaxtrap' })).status).toBe(200);
    expect((await app.op(fred, 'link.create', { id: b, category: 'music', platform: 'Spotify', url: 'https://open.spotify.com/artist/abc' })).status).toBe(200);
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'not a link', '']) expect((await app.op(fred, 'link.create', { id: id(), url: bad })).status, bad).toBe(400);
    let s = await app.state(az);
    expect(s.links.map((l) => [l.url, l.handle, l.sort, l.added_by])).toEqual([['https://instagram.com/thesaxtrap', '@thesaxtrap', 0, 'fred'], ['https://open.spotify.com/artist/abc', '', 1, 'fred']]);
    expect((await app.op(az, 'link.update', { id: a, patch: { url: 'ftp://x.y' } })).status).toBe(400);
    await app.op(az, 'link.update', { id: a, patch: { label: 'Main IG', url: 'instagram.com/saxtrap' } });
    await app.op(az, 'link.reorder', { ids: [b, a] });
    s = await app.state(az);
    expect(s.links.map((l) => l.id)).toEqual([b, a]);
    expect(s.links[1]).toMatchObject({ label: 'Main IG', url: 'https://instagram.com/saxtrap' });
  });
  test('manual tasks, releases with ordered beats, ideas with comments', async () => {
    const t = id(); await app.op(fred, 'task.create', { id: t, title: 'Order hard drive', assignee: 'azaiah', due_on: '2027-01-15' });
    await app.op(az, 'task.update', { id: t, patch: { status: 'done' } });
    const r = id(); await app.op(fred, 'release.create', { id: r, title: 'Vol. 1', kind: 'volume', release_date: '2027-02-01' });
    const b1 = await beat(fred, 'Track A'), b2 = await beat(fred, 'Track B');
    await app.op(fred, 'release.beats', { id: r, beatIds: [b2, b1] });
    const i = id(); await app.op(az, 'idea.create', { id: i, title: 'Smoke pass', body: 'Slow smoke over the logo', tags: ['visual', 'visual', 'loop'] });
    await app.op(fred, 'idea.update', { id: i, patch: { status: 'planned' } });
    await app.op(fred, 'comment.create', { id: id(), target_type: 'idea', target_id: i, body: 'Yes' });
    const s = await app.state(fred);
    const task = s.tasks.find((x) => x.id === t)!;
    expect(task).toMatchObject({ status: 'done', assignee: 'azaiah', due_on: '2027-01-15' }); expect(task.done_at).toBeGreaterThan(0);
    expect(s.releases.find((x) => x.id === r)).toMatchObject({ title: 'Vol. 1', kind: 'volume', release_date: '2027-02-01' });
    expect(s.beats.filter((x) => x.release_id === r).sort((a, b) => a.release_sort - b.release_sort).map((x) => x.id)).toEqual([b2, b1]);
    expect(s.ideas.find((x) => x.id === i)).toMatchObject({ status: 'planned', tags: ['visual', 'loop'] });
    await app.op(fred, 'release.beats', { id: r, beatIds: [b1] });
    expect((await find(b2)).release_id).toBeNull();
  });
  test('seen marks are per person and write no activity', async () => {
    const before = (await app.state(fred)).activity.length;
    await app.call('POST', '/seen', fred, { section: 'beats' });
    const f = await app.state(fred), a = await app.state(az);
    expect(f.seen.beats).toBeGreaterThan(0); expect(a.seen.beats).toBeUndefined();
    expect(f.activity.length).toBe(before);
  });
});

describe('trash', () => {
  test('delete hides, restore brings back, delete forever removes the files from storage', async () => {
    const bid = await beat(fred, 'Throwaway');
    const audio = await app.upload(fred, bid, 'beat_audio', 'throwaway.wav', 500, { thumb: btoa('x') });
    await app.op(fred, 'trash.delete', { kind: 'beat', id: bid });
    expect((await app.state(fred)).beats.some((b) => b.id === bid)).toBe(false);
    let trash = (await app.call('GET', '/trash', az)).data.items;
    expect(trash.find((t: any) => t.id === bid)).toMatchObject({ kind: 'beat', title: 'Throwaway' });
    // the name is free again while it sits in Trash, and restoring keeps slugs unique
    const twin = await beat(fred, 'Throwaway');
    await app.op(az, 'trash.restore', { kind: 'beat', id: bid });
    const s = await app.state(fred);
    expect(s.beats.find((b) => b.id === bid)!.slug).toBe('throwaway-2');
    expect(s.beats.find((b) => b.id === twin)!.slug).toBe('throwaway');
    // not in Trash: cannot be deleted forever
    expect((await app.op(fred, 'trash.purge', { kind: 'beat', id: bid })).status).toBe(404);
    await app.op(fred, 'trash.delete', { kind: 'beat', id: bid });
    expect((await app.op(fred, 'trash.purge', { kind: 'beat', id: bid })).status).toBe(200);
    expect(app.removed).toEqual(expect.arrayContaining([audio.path, `thumbs/${audio.id}.jpg`]));
    trash = (await app.call('GET', '/trash', az)).data.items;
    expect(trash.some((t: any) => t.id === bid)).toBe(false);
    expect(await app.db.query(`select 1 from saxtrap.files where owner_id = $1::text::uuid`, [bid])).toHaveLength(0);
    expect(await app.db.query(`select 1 from saxtrap.tasks where beat_id = $1::text::uuid`, [bid])).toHaveLength(0);
  });
  test('links, tasks, ideas and posts go to Trash and come back', async () => {
    const l = id(); await app.op(fred, 'link.create', { id: l, url: 'example.com/x', label: 'Temp' });
    await app.op(fred, 'trash.delete', { kind: 'link', id: l });
    expect((await app.state(fred)).links.some((x) => x.id === l)).toBe(false);
    await app.op(fred, 'trash.restore', { kind: 'link', id: l });
    expect((await app.state(fred)).links.some((x) => x.id === l)).toBe(true);
    expect((await app.op(fred, 'trash.delete', { kind: 'members', id: l })).status).toBe(400);
    expect((await app.op(fred, 'trash.delete', { kind: 'link', id: id() })).status).toBe(404);
  });
  test('Trash is purged after 30 days, and unfinished uploads after a day', async () => {
    const { purgeExpired } = await import('../server/db/trash');
    const { dropStalePending } = await import('../server/db/files');
    const bid = await beat(fred, 'Old Trash'); const f = await app.upload(fred, bid, 'beat_audio', 'old.wav');
    const keep = await beat(fred, 'Fresh Trash');
    await app.op(fred, 'trash.delete', { kind: 'beat', id: bid }); await app.op(fred, 'trash.delete', { kind: 'beat', id: keep });
    await app.db.query(`update saxtrap.beats set deleted_at = now() - interval '31 days' where id = $1::text::uuid`, [bid]);
    const r = await app.db.tx((q) => purgeExpired(q));
    expect(r.count).toBe(1); expect(r.paths).toContain(f.path);
    expect(await app.db.query(`select 1 from saxtrap.beats where id = $1::text::uuid`, [keep])).toHaveLength(1);
    const pid = id(); const live = await beat(fred, 'Pending Owner');
    const c = await app.call('POST', '/files', fred, { id: pid, owner_type: 'beat', owner_id: live, slot: 'other', name: 'never.zip', size: 5 });
    expect(await dropStalePending(app.db)).toEqual([]);
    await app.db.query(`update saxtrap.files set created_at = now() - interval '25 hours' where id = $1::text::uuid`, [pid]);
    expect(await dropStalePending(app.db)).toEqual([c.data.upload.metadata.objectName]);
  });
  test('the migrations ran against the saxtrap schema only and can run again', async () => {
    const { pgliteDb } = await import('../server/db/pglite');
    const again = await pgliteDb(); // a second boot applies every migration file again on a fresh database
    const t = await again.query<{ n: number }>(`select count(*)::int as n from information_schema.tables where table_schema = 'saxtrap'`);
    expect(t[0].n).toBe(14);
    const other = await again.query<{ table_schema: string }>(`select distinct table_schema from information_schema.tables where table_schema not in ('saxtrap','storage','pg_catalog','information_schema')`);
    expect(other).toEqual([]);
    await again.close();
  });
});
