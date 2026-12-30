/**
 * The beat pipeline as pure rules. The server applies them inside the write's transaction.
 *
 *   uploaded -> in_visuals -> visuals_ready -> approved -> scheduled -> posted
 *
 * Automatic moves fire only on their own trigger and only from the statuses they expect,
 * so a manual move is never undone by the portal. A later real event can move the beat on again.
 */
import type { BeatStatus, FileKind, PlatformDef, PostStatus, Role, Slot } from './types';
import { otherRole } from './types';

export const ORDER: BeatStatus[] = ['uploaded', 'in_visuals', 'visuals_ready', 'approved', 'scheduled', 'posted'];
export const isStatus = (s: unknown): s is BeatStatus => typeof s === 'string' && (ORDER as string[]).includes(s);

export type PipelineEvent =
  | { type: 'claim' }
  | { type: 'unclaim' }
  | { type: 'visual_uploaded'; has16x9: boolean; has9x16: boolean }
  | { type: 'approve' }
  | { type: 'request_changes' }
  | { type: 'posts_changed'; posts: { status: PostStatus; scheduled_for: number | null }[] };

/** The status a beat moves to after an event, or null when it stays where it is. */
export function nextStatus(current: BeatStatus, ev: PipelineEvent): BeatStatus | null {
  switch (ev.type) {
    case 'claim':
      return current === 'uploaded' ? 'in_visuals' : null;
    case 'unclaim':
      return current === 'in_visuals' ? 'uploaded' : null;
    case 'visual_uploaded':
      if (!ev.has16x9 || !ev.has9x16) return null;
      return current === 'uploaded' || current === 'in_visuals' ? 'visuals_ready' : null;
    case 'approve':
      return current === 'approved' || current === 'scheduled' || current === 'posted' ? null : 'approved';
    case 'request_changes':
      return current === 'in_visuals' ? null : 'in_visuals';
    case 'posts_changed': {
      const live = ev.posts.filter((p) => p.status !== 'skipped');
      if (!live.length) return null;
      const allPosted = live.every((p) => p.status === 'posted');
      if (allPosted) return current === 'approved' || current === 'scheduled' ? 'posted' : null;
      const anyDated = live.some((p) => p.status !== 'posted' && p.scheduled_for != null);
      if (anyDated && current === 'approved') return 'scheduled';
      // a post was un-posted or lost its date: step back only from the status this rule set
      if (current === 'posted') return anyDated || live.some((p) => p.status === 'posted') ? 'scheduled' : 'approved';
      if (current === 'scheduled' && !anyDated && !live.some((p) => p.status === 'posted')) return 'approved';
      return null;
    }
  }
}

export const visualsTaskKey = (beatId: string) => `visuals:${beatId}`;
export const reviewTaskKey = (beatId: string) => `review:${beatId}`;

/** Review goes to the other person, not the one who delivered the visuals. */
export const reviewerFor = (deliveredBy: Role): Role => otherRole(deliveredBy);

/** One planned post per platform, each pointed at the visual with the matching aspect. */
export function plannedPosts(platforms: PlatformDef[], visuals: { v16x9: string | null; v9x16: string | null }) {
  return platforms.map((p) => ({ platform: p.id, file_id: p.aspect === '16:9' ? visuals.v16x9 : visuals.v9x16 }));
}

/** The post status that follows from its own fields. Posted and skipped are set by hand. */
export function postStatusFor(cur: PostStatus, scheduled_for: number | null): PostStatus {
  if (cur === 'posted' || cur === 'skipped') return cur;
  return scheduled_for != null ? 'scheduled' : 'planned';
}

/** Which slot a dropped video belongs in, from its pixel size. Null means "ask". */
export function slotForVideo(width?: number | null, height?: number | null): Slot | null {
  if (!width || !height) return null;
  const r = width / height;
  if (Math.abs(r - 16 / 9) / (16 / 9) < 0.06) return 'visual_16x9';
  if (Math.abs(r - 9 / 16) / (9 / 16) < 0.06) return 'visual_9x16';
  return null;
}

export function kindOf(name: string, mime = ''): FileKind {
  const ext = name.toLowerCase().split('.').pop() || '';
  if (mime.startsWith('video/') || ['mp4', 'mov', 'm4v', 'webm'].includes(ext)) return 'video';
  if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) return 'image';
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'm4a', 'aif', 'aiff', 'flac', 'aac', 'ogg'].includes(ext)) return 'audio';
  if (['zip', 'rar', '7z'].includes(ext)) return 'archive';
  if (['pdf', 'txt', 'doc', 'docx', 'md'].includes(ext)) return 'doc';
  return 'other';
}

/** File name safe for a storage path: ASCII, no separators, bounded length, extension kept. */
export function safeName(name: string): string {
  const base = String(name || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').split(/[\\/]/).pop() || '';
  const m = base.match(/^(.*?)(\.[A-Za-z0-9]{1,8})?$/) || [];
  const stem = (m[1] || '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/\.+/g, '.').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80) || 'file';
  const ext = (m[2] || '').toLowerCase();
  return stem + ext;
}

/** "sax_trap-140bpm FINAL (2).wav" -> "Sax Trap Final" */
export function titleFromFile(name: string): string {
  let s = name.replace(/\.[A-Za-z0-9]{1,8}$/, '');
  s = s.replace(/[_]+/g, ' ').replace(/\s*\(\d+\)\s*$/, '');
  s = s.replace(/\b\d{2,3}\s*bpm\b/gi, ' ').replace(/\b(prod\.?( by)?|master(ed)?|mix(ed)?|bounce|untagged|tagged)\b/gi, ' ');
  s = s.replace(/[-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return 'Untitled beat';
  return s.split(' ').map((w) => (w.length > 3 && w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w[0].toUpperCase() + w.slice(1))).join(' ');
}

export function slugify(title: string): string {
  return title.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'beat';
}

/** Byte ranges for sending a file in fixed-size parts. The last part carries the remainder. */
export function planChunks(size: number, chunkSize: number): { index: number; start: number; end: number }[] {
  if (!(size >= 0) || !(chunkSize > 0)) throw new Error('bad size');
  if (size === 0) return [{ index: 0, start: 0, end: 0 }];
  const out: { index: number; start: number; end: number }[] = [];
  for (let i = 0, start = 0; start < size; i++, start += chunkSize) out.push({ index: i, start, end: Math.min(size, start + chunkSize) });
  return out;
}
