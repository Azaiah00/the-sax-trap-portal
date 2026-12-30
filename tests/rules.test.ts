import { describe, expect, test } from 'vitest';
import { cleanHandle, isSafeHref, linksAsText, normalizeUrl } from '../shared/links';
import { nextStatus, planChunks, plannedPosts, postStatusFor, reviewerFor, safeName, slotForVideo, slugify, titleFromFile, kindOf } from '../shared/pipeline';
import type { BeatStatus, PlatformDef } from '../shared/types';

const ALL: BeatStatus[] = ['uploaded', 'in_visuals', 'visuals_ready', 'approved', 'scheduled', 'posted'];
const post = (status: any, scheduled_for: number | null = null) => ({ status, scheduled_for });

describe('pipeline transitions', () => {
  test('claiming moves an uploaded beat into visuals and nothing else', () => {
    expect(nextStatus('uploaded', { type: 'claim' })).toBe('in_visuals');
    for (const s of ALL.slice(1)) expect(nextStatus(s, { type: 'claim' })).toBeNull();
    expect(nextStatus('in_visuals', { type: 'unclaim' })).toBe('uploaded');
    expect(nextStatus('approved', { type: 'unclaim' })).toBeNull();
  });
  test('visuals are ready only with both the 16:9 and the 9:16', () => {
    expect(nextStatus('in_visuals', { type: 'visual_uploaded', has16x9: true, has9x16: false })).toBeNull();
    expect(nextStatus('in_visuals', { type: 'visual_uploaded', has16x9: false, has9x16: true })).toBeNull();
    expect(nextStatus('in_visuals', { type: 'visual_uploaded', has16x9: true, has9x16: true })).toBe('visuals_ready');
    expect(nextStatus('uploaded', { type: 'visual_uploaded', has16x9: true, has9x16: true })).toBe('visuals_ready');
  });
  test('a new visual never pulls an approved, scheduled or posted beat backwards', () => {
    for (const s of ['visuals_ready', 'approved', 'scheduled', 'posted'] as BeatStatus[]) expect(nextStatus(s, { type: 'visual_uploaded', has16x9: true, has9x16: true })).toBeNull();
  });
  test('approve and ask for changes', () => {
    expect(nextStatus('visuals_ready', { type: 'approve' })).toBe('approved');
    expect(nextStatus('in_visuals', { type: 'approve' })).toBe('approved');
    expect(nextStatus('scheduled', { type: 'approve' })).toBeNull();
    expect(nextStatus('visuals_ready', { type: 'request_changes' })).toBe('in_visuals');
    expect(nextStatus('approved', { type: 'request_changes' })).toBe('in_visuals');
    expect(nextStatus('in_visuals', { type: 'request_changes' })).toBeNull();
  });
  test('a dated post schedules an approved beat', () => {
    expect(nextStatus('approved', { type: 'posts_changed', posts: [post('scheduled', 5), post('planned')] })).toBe('scheduled');
    expect(nextStatus('approved', { type: 'posts_changed', posts: [post('planned'), post('planned')] })).toBeNull();
  });
  test('all posts that are not skipped being posted marks the beat posted', () => {
    expect(nextStatus('scheduled', { type: 'posts_changed', posts: [post('posted'), post('skipped'), post('posted')] })).toBe('posted');
    expect(nextStatus('approved', { type: 'posts_changed', posts: [post('posted')] })).toBe('posted');
    expect(nextStatus('scheduled', { type: 'posts_changed', posts: [post('posted'), post('scheduled', 9)] })).toBeNull();
    expect(nextStatus('approved', { type: 'posts_changed', posts: [post('skipped')] })).toBeNull();
    expect(nextStatus('approved', { type: 'posts_changed', posts: [] })).toBeNull();
  });
  test('un-posting or removing a date steps back one stage', () => {
    expect(nextStatus('posted', { type: 'posts_changed', posts: [post('posted'), post('scheduled', 9)] })).toBe('scheduled');
    expect(nextStatus('posted', { type: 'posts_changed', posts: [post('posted'), post('planned')] })).toBe('scheduled');
    expect(nextStatus('posted', { type: 'posts_changed', posts: [post('planned'), post('planned')] })).toBe('approved');
    expect(nextStatus('scheduled', { type: 'posts_changed', posts: [post('planned'), post('planned')] })).toBe('approved');
  });
  test('automatic moves never fight a manual one', () => {
    // moved by hand to a stage the trigger does not expect: the trigger leaves it alone
    expect(nextStatus('uploaded', { type: 'posts_changed', posts: [post('scheduled', 5)] })).toBeNull();
    expect(nextStatus('in_visuals', { type: 'posts_changed', posts: [post('posted')] })).toBeNull();
    expect(nextStatus('visuals_ready', { type: 'posts_changed', posts: [post('posted')] })).toBeNull();
    expect(nextStatus('posted', { type: 'visual_uploaded', has16x9: true, has9x16: true })).toBeNull();
    expect(nextStatus('posted', { type: 'claim' })).toBeNull();
  });
  test('review goes to the other person', () => {
    expect(reviewerFor('fred')).toBe('azaiah');
    expect(reviewerFor('azaiah')).toBe('fred');
  });
});

describe('posts created on approval', () => {
  const platforms: PlatformDef[] = [{ id: 'youtube', label: 'YouTube', aspect: '16:9' }, { id: 'tiktok', label: 'TikTok', aspect: '9:16' }, { id: 'x', label: 'X', aspect: '16:9' }];
  test('one per platform, each pointed at the visual with the matching aspect', () => {
    expect(plannedPosts(platforms, { v16x9: 'wide', v9x16: 'tall' })).toEqual([
      { platform: 'youtube', file_id: 'wide' }, { platform: 'tiktok', file_id: 'tall' }, { platform: 'x', file_id: 'wide' },
    ]);
    expect(plannedPosts(platforms, { v16x9: null, v9x16: 'tall' })[0].file_id).toBeNull();
  });
  test('a post status follows its date unless posted or skipped', () => {
    expect(postStatusFor('planned', 5)).toBe('scheduled');
    expect(postStatusFor('scheduled', null)).toBe('planned');
    expect(postStatusFor('posted', null)).toBe('posted');
    expect(postStatusFor('skipped', 5)).toBe('skipped');
  });
});

describe('upload planning and file names', () => {
  test('chunks cover the file exactly, in order, with the remainder last', () => {
    const MB = 1024 * 1024;
    const p = planChunks(300 * MB, 6 * MB);
    expect(p.length).toBe(50);
    expect(p[0]).toEqual({ index: 0, start: 0, end: 6 * MB });
    expect(p[49].end).toBe(300 * MB);
    const odd = planChunks(13 * MB + 7, 6 * MB);
    expect(odd.map((c) => c.end - c.start)).toEqual([6 * MB, 6 * MB, MB + 7]);
    for (let i = 1; i < odd.length; i++) expect(odd[i].start).toBe(odd[i - 1].end);
    expect(planChunks(5, 6 * MB)).toEqual([{ index: 0, start: 0, end: 5 }]);
    expect(planChunks(6 * MB, 6 * MB).length).toBe(1);
    expect(planChunks(0, 6 * MB).length).toBe(1);
    expect(() => planChunks(-1, 6)).toThrow();
    expect(() => planChunks(10, 0)).toThrow();
  });
  test('uploaded file names are made safe for a storage path', () => {
    expect(safeName('../../etc/passwd')).toBe('passwd');
    expect(safeName('C:\\Users\\me\\My Beat (final) #2.WAV')).toBe('My-Beat-final-2.wav');
    expect(safeName('béat <script>.mp3')).toBe('beat-script.mp3');
    expect(safeName('....')).toBe('file');
    expect(safeName('')).toBe('file');
    expect(safeName('a'.repeat(300) + '.mp4').length).toBeLessThanOrEqual(84);
    expect(safeName('x/y\0z.mp4')).not.toMatch(/[\/\\\0]/);
  });
  test('a beat title is cleaned up from the file name', () => {
    expect(titleFromFile('midnight_sax-140bpm FINAL (2).wav')).toBe('Midnight Sax Final');
    expect(titleFromFile('come through.mp3')).toBe('Come Through');
    expect(titleFromFile('___.wav')).toBe('Untitled beat');
    expect(slugify('Come Through!')).toBe('come-through');
  });
  test('a dropped video finds its slot from its size', () => {
    expect(slotForVideo(1920, 1080)).toBe('visual_16x9');
    expect(slotForVideo(3840, 2160)).toBe('visual_16x9');
    expect(slotForVideo(1080, 1920)).toBe('visual_9x16');
    expect(slotForVideo(1080, 1080)).toBeNull();
    expect(slotForVideo(1080, 1350)).toBeNull();
    expect(slotForVideo(0, 0)).toBeNull();
  });
  test('file kinds', () => {
    expect(kindOf('a.wav')).toBe('audio'); expect(kindOf('a.MOV')).toBe('video'); expect(kindOf('a.png')).toBe('image');
    expect(kindOf('stems.zip')).toBe('archive'); expect(kindOf('a.xyz')).toBe('other');
  });
});

describe('link validation', () => {
  test('https is added when missing and the URL is normalised', () => {
    expect(normalizeUrl('instagram.com/thesaxtrap')).toEqual({ ok: true, url: 'https://instagram.com/thesaxtrap' });
    expect(normalizeUrl('  HTTP://Example.com/a?b=1 ')).toEqual({ ok: true, url: 'http://example.com/a?b=1' });
    expect(normalizeUrl('https://open.spotify.com/artist/x')).toEqual({ ok: true, url: 'https://open.spotify.com/artist/x' });
  });
  test('an email address becomes a mailto link', () => {
    expect(normalizeUrl('hello@example.com')).toEqual({ ok: true, url: 'mailto:hello@example.com' });
  });
  test('anything that is not a web link is refused', () => {
    for (const bad of ['', '   ', 'javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<b>x</b>', 'file:///etc/passwd', 'ftp://example.com', 'vbscript:x',
      'https://user:pass@example.com', 'not a link', 'https://', 'localhost', 'https://exa mple.com', 'https://example.com/"onmouseover="x', 'mailto:a@b.c?subject=<x>']) {
      expect(normalizeUrl(bad).ok, bad).toBe(false);
    }
  });
  test('only http(s) and plain mailto values render as anchors', () => {
    expect(isSafeHref('https://example.com')).toBe(true);
    expect(isSafeHref('http://example.com')).toBe(true);
    expect(isSafeHref('mailto:a@example.com')).toBe(true);
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'example.com', '', null, undefined, 'mailto:a@b.c?body=x', ' javascript:alert(1)']) expect(isSafeHref(bad as any), String(bad)).toBe(false);
  });
  test('handles and the copy-all block', () => {
    expect(cleanHandle('the sax trap')).toBe('@thesaxtrap');
    expect(cleanHandle('@thesaxtrap')).toBe('@thesaxtrap');
    expect(cleanHandle('')).toBe('');
    expect(linksAsText([{ platform: 'Instagram', label: '', url: 'https://instagram.com/x' }, { platform: '', label: 'Store', url: 'https://s.example.com/' }]))
      .toBe('Instagram: https://instagram.com/x\nStore: https://s.example.com/');
  });
});
