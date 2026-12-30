import type { BeatStatus, FileKind, IdeaStatus, LinkCategory, ReleaseKind, ReleaseStatus, Role, Slot, TaskStatus } from './types';

export const BRAND = { name: 'The Sax Trap', portal: 'The Sax Trap Portal' };

export const COLORS: { token: string; hex: string; use: string }[] = [
  { token: 'Ink', hex: '#090909', use: 'Page background' },
  { token: 'Ink 2', hex: '#111112', use: 'Cards and rails' },
  { token: 'Ink 3', hex: '#1A1A1C', use: 'Raised surfaces, inputs' },
  { token: 'Line', hex: '#2A2A2D', use: 'Hairlines and borders' },
  { token: 'Red', hex: '#E53128', use: 'The brand red' },
  { token: 'Red hot', hex: '#FF4A3D', use: 'Hover, glow, small red text' },
  { token: 'Red deep', hex: '#7A1410', use: 'Pressed, deep glow' },
  { token: 'Bone', hex: '#F4EFE9', use: 'Text and outlined type' },
  { token: 'Smoke', hex: '#A6A09A', use: 'Secondary text' },
  { token: 'Ash', hex: '#6B6661', use: 'Decoration only' },
];

export const NAMES: Record<Role, string> = { fred: 'Fred', azaiah: 'Azaiah' };
export const INITIALS: Record<Role, string> = { fred: 'FR', azaiah: 'AZ' };

export const STATUSES: { id: BeatStatus; label: string; short: string }[] = [
  { id: 'uploaded', label: 'Uploaded', short: 'Uploaded' },
  { id: 'in_visuals', label: 'In visuals', short: 'Visuals' },
  { id: 'visuals_ready', label: 'Visuals ready', short: 'Review' },
  { id: 'approved', label: 'Approved', short: 'Approved' },
  { id: 'scheduled', label: 'Scheduled', short: 'Scheduled' },
  { id: 'posted', label: 'Posted', short: 'Posted' },
];
export const statusLabel = (s: BeatStatus) => STATUSES.find((x) => x.id === s)?.label || s;

export const SLOTS: { id: Slot; label: string; hint: string; single: boolean }[] = [
  { id: 'beat_audio', label: 'Beat', hint: 'The main audio file', single: true },
  { id: 'beat_tagged', label: 'Tagged version', hint: 'With the voice tag', single: true },
  { id: 'stems', label: 'Stems', hint: 'A zip of the stems', single: true },
  { id: 'cover', label: 'Cover', hint: 'Cover art', single: true },
  { id: 'visual_16x9', label: 'Visual 16:9', hint: 'YouTube and X', single: true },
  { id: 'visual_9x16', label: 'Visual 9:16', hint: 'Shorts, Reels, TikTok', single: true },
  { id: 'clip', label: 'Clips', hint: 'Extra cut-downs', single: false },
  { id: 'thumbnail', label: 'Thumbnail', hint: 'Custom video thumbnail', single: true },
  { id: 'reference', label: 'Reference', hint: 'Anything to look at for the visual', single: false },
  { id: 'other', label: 'Other', hint: 'Everything else', single: false },
];
export const BEAT_SLOTS: Slot[] = SLOTS.map((s) => s.id);
export const slotLabel = (s: Slot) => SLOTS.find((x) => x.id === s)?.label || 'File';
export const isSingleSlot = (s: Slot) => SLOTS.find((x) => x.id === s)?.single ?? false;

export const MAX_FILE_BYTES = 5 * 1024 * 1024 * 1024;
export const ACCEPT: Record<FileKind, string[]> = {
  audio: ['wav', 'mp3', 'm4a', 'flac', 'aiff', 'aif'],
  video: ['mp4', 'mov', 'webm'],
  image: ['jpg', 'jpeg', 'png', 'webp'],
  archive: ['zip'],
  doc: [],
  other: [],
};
export const ACCEPT_ATTR = Object.values(ACCEPT).flat().map((e) => '.' + e).join(',');

export const LINK_CATEGORIES: { id: LinkCategory; label: string }[] = [
  { id: 'social', label: 'Social' },
  { id: 'music', label: 'Music platforms' },
  { id: 'store', label: 'Stores' },
  { id: 'distribution', label: 'Distribution' },
  { id: 'admin', label: 'Admin' },
  { id: 'other', label: 'Other' },
];

/** The picker in the link form. Nothing here is created as a link. */
export const LINK_PLATFORMS: { name: string; category: LinkCategory }[] = [
  { name: 'Instagram', category: 'social' }, { name: 'TikTok', category: 'social' }, { name: 'YouTube', category: 'social' },
  { name: 'Facebook', category: 'social' }, { name: 'X', category: 'social' }, { name: 'Threads', category: 'social' },
  { name: 'SoundCloud', category: 'music' }, { name: 'Spotify', category: 'music' }, { name: 'Apple Music', category: 'music' },
  { name: 'YouTube Music', category: 'music' }, { name: 'Amazon Music', category: 'music' }, { name: 'Tidal', category: 'music' },
  { name: 'Audiomack', category: 'music' }, { name: 'Bandcamp', category: 'store' }, { name: 'BeatStars', category: 'store' },
  { name: 'Airbit', category: 'store' }, { name: 'Traktrain', category: 'store' }, { name: 'Linktree', category: 'other' },
  { name: 'Website', category: 'other' }, { name: 'Email', category: 'admin' },
];

/** Caption length limits per platform id (characters). */
export const CAPTION_LIMITS: Record<string, number> = {
  youtube: 5000, youtube_shorts: 5000, instagram: 2200, tiktok: 2200, facebook: 2200, x: 280,
};

export const TASK_STATUSES: { id: TaskStatus; label: string }[] = [
  { id: 'todo', label: 'To do' }, { id: 'doing', label: 'Doing' }, { id: 'done', label: 'Done' },
];
export const IDEA_STATUSES: { id: IdeaStatus; label: string }[] = [
  { id: 'new', label: 'New' }, { id: 'discussing', label: 'Discussing' }, { id: 'planned', label: 'Planned' }, { id: 'done', label: 'Done' },
];
export const RELEASE_KINDS: { id: ReleaseKind; label: string }[] = [
  { id: 'volume', label: 'Volume' }, { id: 'tape', label: 'Tape' }, { id: 'pack', label: 'Pack' }, { id: 'single', label: 'Single' },
];
export const RELEASE_STATUSES: { id: ReleaseStatus; label: string }[] = [
  { id: 'planning', label: 'Planning' }, { id: 'in_progress', label: 'In progress' }, { id: 'released', label: 'Released' },
];

export const KEYS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'].flatMap((k) => [`${k} major`, `${k} minor`]);

export const CONTENT_RULES = [
  'Use the real logo lettering. Never rebuild the wordmark with a font.',
  'The full logo with the figure goes only where it suits: covers, the login screen, the brand kit.',
  'Visuals stay sensual, never explicit.',
  'Calls to action say "message us". No keyword-DM prompts.',
];
