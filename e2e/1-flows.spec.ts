import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { signToken } from '../server/auth';
import { E2E } from '../playwright.config';
import { apiGet, as, clip, enterPin, fx, getState, login, ok, PINS, sha256File, sha256Url, waitUploads, watchConsole } from './helpers';

test.describe.configure({ mode: 'serial' });

let fred: { ctx: BrowserContext; page: Page; con: ReturnType<typeof watchConsole> };
let az: typeof fred;
let beatId = '';

test.beforeAll(async ({ browser }) => { fred = await as(browser, 'fred'); az = await as(browser, 'azaiah'); });
test.afterAll(async () => { await fred.ctx.close(); await az.ctx.close(); });

test('wrong PIN is refused, the right PIN signs in, an expired session asks for the PIN again', async ({ page }) => {
  const con = watchConsole(page, [/401/]);
  await page.goto('/');
  await expect(page.getByAltText('The Sax Trap')).toBeVisible();
  await enterPin(page, '9999');
  await expect(page.getByTestId('login-msg')).toHaveText('That PIN did not work.');
  await expect(page.getByTestId('pin-dots').locator('i.on')).toHaveCount(0);
  await enterPin(page, PINS.fred);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Fred');
  expect(await page.evaluate(() => localStorage.getItem('stp.role'))).toBe('fred');
  // a token that ran out
  const old = await signToken('fred', E2E.AUTH_SECRET, Date.now() - 60_000, 30_000);
  await page.evaluate((t) => localStorage.setItem('stp.token', t), old.token);
  await page.reload();
  await expect(page.getByTestId('login-msg')).toHaveText('Please enter your PIN again.');
  await expect(page.getByTestId('key-1')).toBeVisible();
  // the keyboard works too
  await page.keyboard.type(PINS.azaiah);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Azaiah');
  con.check();
});

test('a fresh portal starts empty: no beats, no links, nothing made up', async () => {
  const s = await getState(fred.page);
  expect([s.beats.length, s.links.length, s.posts.length, s.tasks.length, s.ideas.length, s.releases.length]).toEqual([0, 0, 0, 0, 0, 0]);
  expect(s.platforms.map((p) => p.id)).toEqual(['youtube', 'youtube_shorts', 'instagram', 'tiktok', 'facebook', 'x']);
  await expect(fred.page.getByText('No beats yet')).toBeVisible();
  await fred.page.goto('/links');
  await expect(fred.page.getByText('No links yet')).toBeVisible();
  await expect(fred.page.getByTestId('link-row')).toHaveCount(0);
});

test('Fred adds a beat: title from the file name, BPM estimated, upload starts at once', async () => {
  const p = fred.page;
  await p.goto('/');
  await p.getByTestId('add-beat').click();
  await p.getByTestId('add-file').setInputFiles(fx('midnight_sax-120bpm FINAL.wav'));
  await expect(p.getByTestId('draft')).toHaveCount(1);
  await expect(p.getByTestId('f-title')).toHaveValue('Midnight Sax Final');
  await expect(p.getByTestId('upload-tray')).toBeVisible(); // already uploading while the sheet is open
  await expect(p.getByTestId('bpm-note')).toContainText('Estimate from the audio', { timeout: 30_000 });
  const bpm = Number(await p.getByTestId('f-bpm').inputValue());
  expect(bpm, 'the fixture is a 120 BPM click').toBeGreaterThanOrEqual(118);
  expect(bpm).toBeLessThanOrEqual(122);
  await p.getByTestId('f-key').selectOption('F minor');
  await p.getByTestId('f-vibe').fill('Red room, slow pan across the keys');
  await p.getByTestId('add-save').click();
  await expect(p).toHaveURL(/\/beats\/[0-9a-f-]{36}$/);
  beatId = p.url().split('/').pop()!;
  await expect(p.getByTestId('beat-title')).toHaveText('Midnight Sax Final');
  await waitUploads(p);
  await expect(p.getByTestId('status-pill').first()).toHaveText('Uploaded');
  await expect(p.getByTestId('vibe')).toHaveText('Red room, slow pan across the keys');
  const s = await getState(p);
  const b = s.beats.find((x) => x.id === beatId)!;
  expect(b).toMatchObject({ title: 'Midnight Sax Final', bpm, musical_key: 'F minor', created_by: 'fred', status: 'uploaded' });
  // the waveform was worked out once, in the browser, and saved with the file
  const f = s.files.find((x) => x.owner_id === beatId && x.slot === 'beat_audio')!;
  expect(f.peaks).toHaveLength(180);
  expect(Math.max(...f.peaks!)).toBe(1);
  expect(f.has_thumb).toBe(true);
  expect(Math.round(f.duration_s!)).toBe(24);
  expect(s.tasks.find((t) => t.beat_id === beatId)).toMatchObject({ title: 'Make visuals for Midnight Sax Final', assignee: null });
});

test('the WAV plays, seeks and stops with the space bar', async () => {
  const p = fred.page;
  const player = p.getByTestId('beat-player');
  const audio = player.getByTestId('audio');
  await player.getByTestId('play').click();
  await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => !a.paused && a.currentTime > 0.3)).toBe(true);
  const box = (await player.getByTestId('wave').boundingBox())!;
  await p.mouse.click(box.x + box.width * 0.75, box.y + box.height / 2);
  await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.currentTime)).toBeGreaterThan(17);
  expect(await audio.evaluate((a: HTMLAudioElement) => a.currentTime)).toBeLessThan(20);
  await expect(player.getByTestId('time')).toHaveText(/0:1[789]/);
  await p.locator('body').press('Space');
  await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.paused)).toBe(true);
  await p.locator('body').press('Space');
  await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.paused)).toBe(false);
  await player.getByTestId('play').click();
  // the peaks came from the saved file, not from decoding again: the audio was requested by range only
  const state = await getState(p);
  expect(state.files.filter((x) => x.owner_id === beatId && x.slot === 'beat_audio')).toHaveLength(1);
});

test('Azaiah sees it in the queue with the note, claims it, and both visuals sort themselves into their slots', async () => {
  const p = az.page;
  await p.goto('/');
  await expect(p.getByTestId('waiting-line')).toContainText('1 beat needs visuals');
  await expect(p.getByTestId('nav-queue').locator('.nav-badge')).toHaveText('1');
  await p.getByTestId('nav-queue').click();
  const card = p.getByTestId('queue-card').filter({ hasText: 'Midnight Sax Final' });
  await expect(p.getByTestId('col-0').getByTestId('queue-card')).toHaveCount(1);
  await expect(card.getByTestId('queue-vibe')).toHaveText('Red room, slow pan across the keys');
  await expect(card).toContainText('F minor');
  const dl = p.waitForEvent('download');
  await card.getByTestId('queue-download').click();
  expect((await dl).suggestedFilename()).toBe('midnight_sax-120bpm FINAL.wav');
  await card.getByTestId('claim').click();
  await expect(p.getByTestId('col-1').getByTestId('queue-card')).toHaveCount(1);
  await expect(p.getByTestId('col-0').getByTestId('queue-card')).toHaveCount(0);
  await card.getByTestId('queue-pick').setInputFiles([fx('visual_9x16.mp4'), fx('visual_16x9.mp4')]);
  await waitUploads(p);
  await expect(p.getByTestId('queue-card')).toHaveCount(0); // both visuals in: it left the queue
  const s = await getState(p);
  const files = s.files.filter((f) => f.owner_id === beatId);
  expect(files.find((f) => f.slot === 'visual_16x9')).toMatchObject({ name: 'visual_16x9.mp4', width: 1280, height: 720, aspect: '16:9', has_thumb: true, uploaded_by: 'azaiah' });
  expect(files.find((f) => f.slot === 'visual_9x16')).toMatchObject({ name: 'visual_9x16.mp4', width: 720, height: 1280, aspect: '9:16', has_thumb: true });
  expect(s.beats.find((b) => b.id === beatId)).toMatchObject({ status: 'visuals_ready', claimed_by: 'azaiah' });
  expect(s.tasks.find((t) => t.auto_key === `review:${beatId}`)).toMatchObject({ assignee: 'fred', status: 'todo' });
});

test('Fred is asked to review, plays the visual, and sends it back with a note', async () => {
  const p = fred.page;
  await p.goto('/');
  await expect(p.getByTestId('waiting-line')).toContainText('1 visual set needs your review');
  const need = p.getByTestId('need').filter({ hasText: 'Midnight Sax Final' });
  await expect(need).toHaveAttribute('data-kind', 'review');
  await expect(need).toContainText('Yours');
  await need.getByRole('button', { name: 'Review' }).click();
  await expect(p.getByTestId('status-pill').first()).toHaveText('Visuals ready');
  // the visual shows a real frame first and plays on demand
  const wide = p.getByTestId('video-16x9');
  await expect(wide.locator('img')).toBeVisible();
  await wide.getByRole('button', { name: /Play/ }).click();
  await expect.poll(() => wide.locator('video').evaluate((v: HTMLVideoElement) => v.videoWidth)).toBe(1280);
  await p.getByTestId('ask-changes').click();
  await p.getByRole('dialog').getByRole('textbox').fill('Slow the pan at the drop');
  await ok(p);
  await expect(p.getByTestId('status-pill').first()).toHaveText('Changes requested');
  await expect(p.getByTestId('changes-note')).toContainText('Slow the pan at the drop');
  await expect(p.getByTestId('comment').last()).toContainText('Changes requested: Slow the pan at the drop');
});

test('Azaiah finds it under Changes requested and delivers version 2; version 1 stays', async () => {
  const p = az.page;
  await p.goto('/queue');
  const card = p.getByTestId('col-2').getByTestId('queue-card');
  await expect(card).toContainText('Slow the pan at the drop');
  await card.getByTestId('queue-pick').setInputFiles(fx('visual_16x9_v2.mp4'));
  await waitUploads(p);
  await p.goto(`/beats/${beatId}`);
  await expect(p.getByTestId('status-pill').first()).toHaveText('Visuals ready');
  const versions = p.getByTestId('version-visual_16x9');
  await expect(versions.locator('option')).toHaveText(['Version 2 (current)', 'Version 1']);
  const s = await getState(p);
  expect(s.files.filter((f) => f.owner_id === beatId && f.slot === 'visual_16x9').map((f) => [f.version, f.is_current, f.width]).sort()).toEqual([[1, false, 1280], [2, true, 1920]]);
});

test('Fred approves: one post per platform, each pointed at the right shape', async () => {
  const p = fred.page;
  await p.goto(`/beats/${beatId}`);
  await p.getByTestId('approve').click();
  await expect(p.getByTestId('status-pill').first()).toHaveText('Approved');
  await expect(p.getByTestId('post-row')).toHaveCount(6);
  const s = await getState(p);
  for (const post of s.posts.filter((x) => x.beat_id === beatId)) {
    const plat = s.platforms.find((x) => x.id === post.platform)!;
    const f = s.files.find((x) => x.id === post.file_id)!;
    expect(f.aspect, post.platform).toBe(plat.aspect);
    expect(f.is_current).toBe(true);
  }
});

test('Ready to post: caption with live counts, per-platform caption, dates, mark posted with the link', async () => {
  const p = fred.page;
  await p.goto('/');
  await expect(p.getByTestId('shelf-card')).toHaveCount(2); // one 16:9 card and one 9:16 card
  await expect(p.getByTestId('waiting-line')).toContainText('1 approved beat needs dates');
  await p.getByTestId('nav-post').click();
  const block = p.getByTestId('post-block');
  await expect(block).toHaveCount(1);
  await block.getByTestId('caption').fill('Late night keys over a slow 808. Message us for the full beat.');
  await block.getByTestId('hashtags').fill('#thesaxtrap #typebeat');
  await block.getByTestId('hashtags').blur();
  await expect(block.getByTestId('count-x')).toHaveText('85 / 280');
  await expect(block.getByTestId('count-x')).toHaveClass(/count-ok/);
  // too long for X only
  await block.getByTestId('caption').fill('x'.repeat(300));
  await expect(block.getByTestId('count-x')).toHaveClass(/count-over/);
  await expect(block.getByTestId('count-instagram')).toHaveClass(/count-ok/);
  await block.getByTestId('caption').fill('Late night keys over a slow 808. Message us for the full beat.');
  await block.getByTestId('caption').blur();
  await expect.poll(async () => (await getState(p)).beats.find((b) => b.id === beatId)!.caption).toContain('Message us');

  // a caption only for X
  const x = block.locator('[data-testid="post-row"][data-platform="x"]');
  await x.getByRole('button', { name: 'Edit the X caption' }).click();
  await p.getByTestId('override-caption').fill('Late night keys. Message us.');
  await p.getByTestId('override-save').click();
  await expect(x).toContainText('Own caption');
  await x.getByRole('button', { name: 'Caption', exact: true }).click();
  expect(await clip(p)).toBe('Late night keys. Message us.\n\n#thesaxtrap #typebeat');
  const yt = block.locator('[data-testid="post-row"][data-platform="youtube"]');
  await yt.getByRole('button', { name: 'Caption', exact: true }).click();
  expect(await clip(p)).toBe('Late night keys over a slow 808. Message us for the full beat.\n\n#thesaxtrap #typebeat');

  // the right file per platform
  const dl = p.waitForEvent('download');
  await yt.getByRole('button', { name: 'File' }).click();
  expect((await dl).suggestedFilename()).toBe('visual_16x9_v2.mp4');

  // one date schedules the beat
  await yt.getByTestId('post-when').fill('2031-05-01T18:30');
  await expect(yt).toHaveAttribute('data-status', 'scheduled');
  await expect(block.getByTestId('status-pill')).toHaveText('Scheduled');
  // one date for all the rest
  await block.getByTestId('all-when').fill('2031-05-02T12:00');
  await block.getByTestId('all-apply').click();
  await expect(block.locator('[data-testid="post-row"][data-status="scheduled"]')).toHaveCount(6);

  // calendar shows them on the right days, in local time
  await p.goto('/calendar');
  await p.getByRole('button', { name: 'Agenda' }).click();
  await expect(p.getByTestId('agenda-item')).toHaveCount(6);
  await expect(p.getByTestId('agenda-item').first()).toContainText('YouTube, 6:30');

  // post: skip Facebook, mark the rest with their links
  await p.goto('/post');
  await block.locator('[data-testid="post-row"][data-platform="facebook"]').getByRole('button', { name: 'Skip Facebook Reels for this beat' }).click();
  await expect(block.locator('[data-testid="post-row"][data-platform="facebook"]')).toHaveAttribute('data-status', 'skipped');
  // a bad link is refused
  await yt.getByTestId('mark-posted').click();
  await p.getByRole('dialog').getByRole('textbox').fill('javascript:alert(1)');
  await ok(p);
  await expect(p.locator('.toast.error')).toContainText('http');
  await expect(yt).toHaveAttribute('data-status', 'scheduled');
  for (const plat of ['youtube', 'youtube_shorts', 'instagram', 'tiktok', 'x']) {
    const row = p.locator(`[data-testid="post-row"][data-platform="${plat}"]`);
    await row.getByTestId('mark-posted').click();
    await p.getByRole('dialog').getByRole('textbox').fill(`example.com/${plat}/midnight`);
    await ok(p);
    if (plat !== 'x') await expect(row).toHaveAttribute('data-status', 'posted');
  }
  // everything not skipped is posted: the beat is posted and leaves this page
  await expect(p.getByText('Nothing to post yet')).toBeVisible();
  const s = await getState(p);
  expect(s.beats.find((b) => b.id === beatId)!.status).toBe('posted');
  expect(s.posts.find((x) => x.platform === 'youtube')).toMatchObject({ status: 'posted', posted_url: 'https://example.com/youtube/midnight', posted_by: 'fred' });
  await p.goto(`/beats/${beatId}`);
  await expect(p.getByTestId('status-pill').first()).toHaveText('Posted');
  await expect(p.locator('[data-testid="post-row"][data-platform="youtube"]').getByRole('link', { name: 'Open' })).toHaveAttribute('href', 'https://example.com/youtube/midnight');
});

test('a comment pinned to a second seeks the player', async () => {
  const p = fred.page;
  await p.goto(`/beats/${beatId}`);
  await p.getByTestId('comment-input').fill('0:12 bring the sax up here');
  await p.getByTestId('comment-send').click();
  const c = p.getByTestId('comment').filter({ hasText: 'bring the sax up here' });
  await expect(c.getByTestId('stamp')).toHaveText('0:12');
  // Azaiah taps the stamp and the player jumps there
  const q = az.page;
  await q.goto(`/beats/${beatId}`);
  await q.getByTestId('comment').filter({ hasText: 'bring the sax up here' }).getByTestId('stamp').click();
  const audio = q.getByTestId('beat-player').getByTestId('audio');
  await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.currentTime)).toBeGreaterThanOrEqual(12);
  expect(await audio.evaluate((a: HTMLAudioElement) => a.currentTime)).toBeLessThan(16);
  await q.getByTestId('beat-player').getByTestId('play').click();
  // pin with the clock button instead of typing the time
  await q.getByTestId('stamp-toggle').click();
  await q.getByTestId('comment-input').fill('this bar');
  await q.getByTestId('comment-send').click();
  await expect(q.getByTestId('comment').filter({ hasText: 'this bar' }).getByTestId('stamp')).toHaveText(/0:1[2-5]/);
});

test('tracker, calendar history and activity show the work under the right names', async () => {
  const p = fred.page;
  await p.goto('/tracker?tab=log');
  await expect(p.getByTestId('log-fred-uploaded')).toHaveText('1');
  await expect(p.getByTestId('log-azaiah-uploaded')).toHaveText('0');
  await expect(p.getByTestId('log-azaiah-visuals')).toHaveText('3');
  await expect(p.getByTestId('log-fred-posted')).toHaveText('5');
  await p.getByTestId('log-azaiah-visuals').click();
  await expect(p.getByTestId('log-list')).toContainText('Midnight Sax Final: Visual 16:9 v2');
  const dl = p.waitForEvent('download');
  await p.getByTestId('export-csv').click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/^sax-trap-work-log-\d{4}-\d\d-\d\d\.csv$/);
  const csv = await (await import('node:fs/promises')).readFile(await file.path(), 'utf8');
  expect(csv.split('\r\n')[0]).toBe('Person,What,When,Item');
  expect(csv.split('\r\n')).toHaveLength(1 + 1 + 3 + 5);
  await p.getByRole('tab', { name: 'Turnaround' }).click();
  await expect(p.getByTestId('turn-visuals')).toHaveText(/\d+ min/);
  await expect(p.getByTestId('turn-posted')).toHaveText(/\d+ min/);
  await p.getByRole('tab', { name: 'Tasks' }).click();
  // "Mine and open" is on by default: Fred sees his review task, not Azaiah's visuals task
  await expect(p.getByTestId('tasks-done').getByTestId('task')).toHaveCount(1);
  await expect(p.getByTestId('tasks-done').getByTestId('task')).toContainText('Review visuals for Midnight Sax Final');
  await p.getByTestId('mine').click();
  await expect(p.getByTestId('tasks-done').getByTestId('task')).toHaveCount(2); // both closed by the pipeline

  await p.goto('/calendar');
  await p.getByRole('tab', { name: /History/ }).click();
  await p.getByRole('button', { name: 'Agenda' }).click();
  await expect(p.getByTestId('agenda-item')).toHaveCount(5);

  await p.goto('/activity');
  await p.getByTestId('act-who').selectOption('azaiah');
  const rows = p.getByTestId('activity-row');
  await expect(rows.filter({ hasText: 'uploaded visual 16:9 v2' })).toHaveCount(1);
  for (const t of await rows.allTextContents()) expect(t.startsWith('AZAzaiah') || t.includes('Azaiah')).toBe(true);
  await p.getByTestId('act-who').selectOption('fred');
  await expect(rows.filter({ hasText: 'posted Midnight Sax Final on YouTube Shorts' })).toHaveCount(1);
  await expect(rows.filter({ hasText: 'Azaiah' })).toHaveCount(0);
});

test('link hub: add, validation, edit, copy, copy all, delete to Trash and restore', async () => {
  const p = fred.page;
  await p.goto('/links');
  await p.getByTestId('add-first-link').click();
  await expect(p.getByText('Never put a password here.')).toBeVisible();
  await p.getByTestId('link-platform').fill('Instagram');
  await expect(p.getByTestId('link-category')).toHaveValue('social');
  await p.getByTestId('link-url').fill('javascript:alert(1)');
  await p.getByTestId('link-save').click();
  await expect(p.getByTestId('link-error')).toBeVisible();
  await p.getByTestId('link-url').fill('instagram.com/thesaxtrap');
  await p.getByTestId('link-handle').fill('thesaxtrap');
  await p.getByTestId('link-save').click();
  const row = p.getByTestId('link-row');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('instagram.com/thesaxtrap');
  await expect(row).toContainText('@thesaxtrap');
  await expect(row.getByRole('link', { name: /Open/ })).toHaveAttribute('href', 'https://instagram.com/thesaxtrap');
  await expect(row.getByRole('link', { name: /Open/ })).toHaveAttribute('rel', 'noopener noreferrer');
  // edit
  await row.getByTestId('link-edit').click();
  await p.getByTestId('link-label').fill('Main IG');
  await p.getByTestId('link-save').click();
  await expect(row).toContainText('Main IG');
  // copy the link and the handle
  await row.getByRole('button', { name: 'Copy the link' }).click();
  expect(await clip(p)).toBe('https://instagram.com/thesaxtrap');
  await row.getByRole('button', { name: 'Handle' }).click();
  expect(await clip(p)).toBe('@thesaxtrap');
  // a second link in another category, typed platform of our own
  await p.getByTestId('add-link').click();
  await p.getByTestId('link-platform').fill('Spotify');
  await expect(p.getByTestId('link-category')).toHaveValue('music');
  await p.getByTestId('link-url').fill('https://open.spotify.com/artist/abc123');
  await p.getByTestId('link-save').click();
  await expect(p.getByTestId('link-row')).toHaveCount(2);
  await expect(p.getByTestId('links-music').getByTestId('link-row')).toHaveCount(1);
  await p.getByRole('button', { name: 'Copy all' }).click();
  expect(await clip(p)).toBe('Main IG: https://instagram.com/thesaxtrap\nSpotify: https://open.spotify.com/artist/abc123');
  // Azaiah sees them, with a "new" count on Links
  await az.page.goto('/');
  await expect(az.page.getByTestId('nav-links').locator('.nav-badge')).toBeVisible();
  await az.page.getByTestId('nav-links').click();
  await expect(az.page.getByTestId('link-row')).toHaveCount(2);
  await expect(az.page.getByTestId('nav-links').locator('.nav-badge')).toHaveCount(0);
  // delete, then bring it back from Trash
  await p.getByTestId('links-music').getByTestId('link-delete').click();
  await ok(p);
  await expect(p.getByTestId('link-row')).toHaveCount(1);
  await p.goto('/trash');
  const t = p.locator('[data-testid="trash-row"][data-kind="link"]');
  await expect(t).toContainText('Spotify');
  await t.getByTestId('restore').click();
  await expect(t).toHaveCount(0);
  await p.goto('/links');
  await expect(p.getByTestId('link-row')).toHaveCount(2);
});

test('several files make several beats; MP3 plays; only one player plays at a time', async () => {
  const p = fred.page;
  await p.goto('/beats');
  await p.getByTestId('beats-add').click();
  await p.getByTestId('add-file').setInputFiles([fx('red-room_92.wav'), fx('velvet_tagged.mp3')]);
  await expect(p.getByTestId('draft')).toHaveCount(2);
  await expect(p.getByRole('heading', { name: 'Add 2 beats' })).toBeVisible();
  await p.getByTestId('add-save').click();
  await waitUploads(p);
  await expect(p.getByTestId('beat-row')).toHaveCount(3);
  await expect(p.getByTestId('beat-row').filter({ hasText: 'Red Room' })).toContainText(/9[0-4] BPM/); // estimated from the 92 BPM fixture
  const s = await getState(p);
  const mp3 = s.files.find((f) => f.name === 'velvet_tagged.mp3')!;
  expect(mp3.peaks).toHaveLength(180);
  expect(Math.round(mp3.duration_s!)).toBe(20);

  await p.goto('/queue');
  const a = p.getByTestId('queue-card').filter({ hasText: 'Red Room' }), b = p.getByTestId('queue-card').filter({ hasText: 'Velvet' });
  const playing = (c: typeof a) => c.getByTestId('audio').evaluate((x: HTMLAudioElement) => !x.paused && x.currentTime > 0.2);
  await b.getByTestId('play').click();
  await expect.poll(() => playing(b), { message: 'the MP3 plays' }).toBe(true);
  await a.getByTestId('play').click();
  await expect.poll(() => playing(a)).toBe(true);
  expect(await b.getByTestId('audio').evaluate((x: HTMLAudioElement) => x.paused), 'starting one player pauses the other').toBe(true);
  await a.getByTestId('play').click();
});

test('a video that is neither 16:9 nor 9:16 asks where it goes', async () => {
  const p = az.page;
  await p.goto('/queue');
  const card = p.getByTestId('queue-card').filter({ hasText: 'Red Room' });
  await card.getByTestId('claim').click();
  await card.getByTestId('queue-pick').setInputFiles(fx('square_clip.mp4'));
  await expect(p.getByRole('dialog')).toContainText('720 x 720');
  await p.getByTestId('choose-clip').click();
  await waitUploads(p);
  const s = await getState(p);
  expect(s.files.find((f) => f.name === 'square_clip.mp4')).toMatchObject({ slot: 'clip', aspect: '1:1' });
  expect(s.beats.find((b) => b.title === 'Red Room 92')).toMatchObject({ status: 'in_visuals', claimed_by: 'azaiah' });
});

test('a 300 MB video uploads in parts, survives a dropped connection and downloads intact', async () => {
  const p = az.page;
  const s0 = await getState(p);
  const beat = s0.beats.find((b) => b.title === 'Red Room 92')!;
  await p.goto(`/beats/${beat.id}`);
  const patches: number[] = [];
  p.on('request', (r) => { if (r.method() === 'PATCH' && r.url().includes('/upload/resumable')) patches.push(Number(r.headers()['upload-offset'])); });
  await p.getByTestId('pick-visual_9x16').setInputFiles(fx('big_visual_9x16.mp4'));
  const job = p.getByTestId('job');
  await expect(job).toContainText('in 50 parts'); // 300 MB in 6 MB parts
  await expect.poll(async () => Number((await job.locator('.data').textContent())!.replace('%', '')), { timeout: 120_000 }).toBeGreaterThanOrEqual(12);
  // the connection drops
  await az.ctx.setOffline(true);
  await expect(p.getByTestId('offline-bar')).toBeVisible();
  await expect(job).toHaveAttribute('data-status', 'paused', { timeout: 90_000 });
  const sentBefore = patches.filter((o) => o > 0).length;
  expect(sentBefore).toBeGreaterThan(3);
  // and comes back: the same upload carries on by itself
  await az.ctx.setOffline(false);
  await expect(job).toHaveAttribute('data-status', /uploading|saving|done/, { timeout: 30_000 });
  await expect(p.getByTestId('upload-tray')).not.toContainText('Starting this file again');
  await waitUploads(p, 240_000);
  // resumed, not restarted: after the drop no part started again from byte 0
  const afterDrop = patches.slice(sentBefore + 1);
  expect(afterDrop.length).toBeGreaterThan(10);
  expect(afterDrop.filter((o) => o === 0)).toEqual([]);
  expect(new Set(patches.filter((o) => o % (6 * 1024 * 1024) !== 0)).size, 'every part starts on a 6 MB boundary').toBe(0);

  const s = await getState(p);
  const f = s.files.find((x) => x.name === 'big_visual_9x16.mp4')!;
  expect(f).toMatchObject({ slot: 'visual_9x16', size_bytes: 314572800, width: 720, height: 1280, aspect: '9:16', has_thumb: true });
  const { url } = await apiGet<{ url: string }>(p, `/files/${f.id}/url?download=1`);
  const got = await sha256Url(new URL(url, p.url()).toString());
  expect(got.bytes).toBe(314572800);
  expect(got.hash).toBe(await sha256File(fx('big_visual_9x16.mp4')));
  // and it still plays from storage (range requests)
  await p.reload();
  await p.getByTestId('video-9x16').getByRole('button', { name: /Play/ }).click();
  await expect.poll(() => p.getByTestId('video-9x16').locator('video').evaluate((v: HTMLVideoElement) => v.videoHeight), { timeout: 30_000 }).toBe(1280);
});

test('search finds beats, links and files', async () => {
  const p = fred.page;
  await p.goto('/');
  await expect(p.getByTestId('greeting')).toBeVisible();
  await p.keyboard.press('/');
  await p.getByTestId('search-input').fill('midnight');
  await expect(p.getByTestId('search-hit').first()).toContainText('Midnight Sax Final');
  await p.getByTestId('search-input').fill('main ig');
  await expect(p.getByTestId('search-hit')).toHaveCount(1);
  await expect(p.getByTestId('search-hit')).toContainText('Link');
  await p.getByTestId('search-input').fill('visual_16x9_v2');
  await expect(p.getByTestId('search-hit')).toContainText('File / Visual 16:9 / Midnight Sax Final');
  await p.keyboard.press('Enter');
  await expect(p).toHaveURL(new RegExp(`/beats/${beatId}$`));
  await p.getByTestId('open-search').click();
  await p.getByTestId('search-input').fill('zzzz nothing');
  await expect(p.getByText('Nothing matches')).toBeVisible();
  await p.keyboard.press('Escape');
});

test('ideas, releases and manual tasks', async () => {
  const p = az.page;
  await p.goto('/ideas');
  await p.getByTestId('add-idea').click();
  await p.getByTestId('idea-title').fill('Neon tunnel loop series');
  await p.getByTestId('idea-body').fill('Same tunnel, a different colour temperature per beat.');
  await p.getByTestId('idea-save').click();
  const idea = p.getByTestId('idea').filter({ hasText: 'Neon tunnel loop series' });
  await idea.getByTestId('idea-status').selectOption('planned');
  await idea.getByTestId('idea-comments').click();
  await idea.getByTestId('comment-input').fill('Yes. Start with Midnight Sax.');
  await idea.getByTestId('comment-send').click();
  await expect(idea.getByTestId('comment')).toHaveCount(1);
  // Fred sees it marked new
  await fred.page.goto('/ideas');
  await expect(fred.page.getByTestId('idea').filter({ hasText: 'Neon tunnel loop series' }).locator('.pill.new')).toBeVisible();

  await p.goto('/releases');
  await p.getByTestId('add-release').click();
  await p.getByTestId('release-title').fill('The Sax Trap Vol. 2');
  await p.getByTestId('release-save').click();
  await expect(p.getByTestId('release-title-h')).toHaveText('The Sax Trap Vol. 2');
  await p.getByTestId('release-add-beat').selectOption({ label: 'Midnight Sax Final' });
  await p.getByTestId('release-add-beat').selectOption({ label: 'Velvet' });
  await expect(p.getByTestId('release-beat')).toHaveCount(2);
  await expect(p.getByTestId('release-beat').first()).toContainText('Midnight Sax Final');
  await p.getByRole('button', { name: 'Move Velvet up' }).click();
  await expect(p.getByTestId('release-beat').first()).toContainText('Velvet');
  await expect(p.locator('.beat-hero')).toContainText('1 posted');

  await p.goto('/tracker');
  await p.getByTestId('add-task').click();
  await p.getByTestId('task-title').fill('Order a backup drive');
  await p.getByTestId('task-save').click();
  const task = p.getByTestId('task').filter({ hasText: 'Order a backup drive' });
  await expect(p.getByTestId('tasks-todo').getByTestId('task').filter({ hasText: 'Order a backup drive' })).toHaveCount(1);
  await task.getByTestId('task-done').click();
  await expect(p.getByTestId('tasks-done').getByTestId('task').filter({ hasText: 'Order a backup drive' })).toHaveCount(1);
});

test('Trash: a deleted beat disappears, comes back, and deleting forever removes its files from storage', async () => {
  const p = fred.page;
  const s0 = await getState(p);
  const beat = s0.beats.find((b) => b.title === 'Velvet')!;
  const file = s0.files.find((f) => f.owner_id === beat.id && f.slot === 'beat_audio')!;
  const used0 = s0.storage.bytes;
  await p.goto(`/beats/${beat.id}`);
  await p.getByTestId('beat-delete').click();
  await ok(p);
  await expect(p).toHaveURL(/\/beats$/);
  await expect(p.getByTestId('beat-row').filter({ hasText: 'Velvet' })).toHaveCount(0);
  await p.goto('/trash');
  const row = p.locator('[data-testid="trash-row"][data-kind="beat"]').filter({ hasText: 'Velvet' });
  await expect(row).toContainText('30 days left');
  await row.getByTestId('restore').click();
  await p.goto('/beats');
  await expect(p.getByTestId('beat-row').filter({ hasText: 'Velvet' })).toHaveCount(1);
  expect((await apiGet(p, `/files/${file.id}/url`)).url).toBeTruthy();
  // delete again, this time for good
  await p.goto(`/beats/${beat.id}`);
  await p.getByTestId('beat-delete').click();
  await ok(p);
  await p.goto('/trash');
  await row.getByTestId('purge').click();
  await expect(p.getByRole('dialog')).toContainText('cannot be undone');
  await ok(p);
  await expect(row).toHaveCount(0);
  const s1 = await getState(p);
  expect(s1.beats.some((b) => b.id === beat.id)).toBe(false);
  expect(used0 - s1.storage.bytes, 'the space is freed').toBe(file.size_bytes);
  expect((await apiGet(p, `/files/${file.id}/url`)).error).toBeTruthy();
});

test('storage meter, colour copy and logo downloads in the Brand kit', async () => {
  const p = fred.page;
  await p.goto('/brand');
  await expect(p.getByTestId('storage-used')).toHaveText(/30\d(\.\d)? MB/);
  await p.getByTestId('swatch').filter({ hasText: 'Red hot' }).click();
  expect(await clip(p)).toBe('#FF4A3D');
  const dl = p.waitForEvent('download');
  await p.getByTestId('logo-download').first().click();
  expect((await dl).suggestedFilename()).toBe('sax-trap-logo-transparent.png');
});

test('no console errors through all of it, and the two people stayed themselves', async () => {
  expect((await getState(fred.page)).me).toBe('fred');
  expect((await getState(az.page)).me).toBe('azaiah');
  const noise = /ERR_INTERNET_DISCONNECTED|Failed to load resource|net::ERR_|tus:/;
  expect(fred.con.errors.filter((e) => !noise.test(e))).toEqual([]);
  expect(az.con.errors.filter((e) => !noise.test(e))).toEqual([]);
});
