/** Shapes shared by the server and the browser. Field names match the saxtrap tables. Times are epoch ms. */

export type Role = 'fred' | 'azaiah';
export const ROLES: Role[] = ['fred', 'azaiah'];
export const otherRole = (r: Role): Role => (r === 'fred' ? 'azaiah' : 'fred');

export type BeatStatus = 'uploaded' | 'in_visuals' | 'visuals_ready' | 'approved' | 'scheduled' | 'posted';
export type Slot = 'beat_audio' | 'beat_tagged' | 'stems' | 'visual_16x9' | 'visual_9x16' | 'clip' | 'cover' | 'thumbnail' | 'reference' | 'brand' | 'other';
export type FileKind = 'audio' | 'video' | 'image' | 'archive' | 'doc' | 'other';
export type OwnerType = 'beat' | 'release' | 'idea' | 'comment' | 'brand' | 'post';
export type PostStatus = 'planned' | 'ready' | 'scheduled' | 'posted' | 'skipped';
export type LinkCategory = 'social' | 'music' | 'store' | 'distribution' | 'admin' | 'other';
export type TaskStatus = 'todo' | 'doing' | 'done';
export type IdeaStatus = 'new' | 'discussing' | 'planned' | 'done';
export type ReleaseKind = 'single' | 'volume' | 'tape' | 'pack';
export type ReleaseStatus = 'planning' | 'in_progress' | 'released';
export type Section = 'home' | 'beats' | 'queue' | 'post' | 'calendar' | 'links' | 'tracker' | 'releases' | 'ideas' | 'brand' | 'activity' | 'trash';
export type ActivityType = 'upload' | 'create' | 'update' | 'status' | 'comment' | 'delete' | 'restore' | 'post' | 'claim';
export type TrashKind = 'beat' | 'file' | 'link' | 'task' | 'idea' | 'post' | 'release' | 'comment';

export interface Member { id: Role; name: string; title: string; color: string }

export interface Beat {
  id: string; title: string; slug: string; status: BeatStatus;
  bpm: number | null; musical_key: string | null; genres: string[]; moods: string[];
  vibe: string; notes: string; caption: string; hashtags: string;
  release_id: string | null; release_sort: number; release_date: string | null;
  cover_file_id: string | null; claimed_by: Role | null; claimed_at: number | null;
  visuals_ready_at: number | null; approved_at: number | null;
  changes_requested_at: number | null; changes_note: string;
  created_by: Role; created_at: number; updated_at: number; deleted_at: number | null;
}

export interface FileRec {
  id: string; owner_type: OwnerType; owner_id: string | null; slot: Slot; kind: FileKind;
  name: string; mime: string; size_bytes: number; has_thumb: boolean; thumb_url?: string;
  duration_s: number | null; width: number | null; height: number | null; aspect: string | null;
  peaks: number[] | null; version: number; is_current: boolean; label: string;
  upload_state: 'pending' | 'complete'; uploaded_by: Role; created_at: number; deleted_at: number | null;
}

export interface Post {
  id: string; beat_id: string; platform: string; file_id: string | null; title: string;
  caption: string; hashtags: string; scheduled_for: number | null; status: PostStatus;
  posted_url: string | null; posted_at: number | null; posted_by: Role | null;
  created_by: Role; created_at: number; updated_at: number; deleted_at: number | null;
}

export interface Link {
  id: string; scope: 'label' | 'beat' | 'release'; owner_id: string | null; category: LinkCategory;
  platform: string; label: string; url: string; handle: string; notes: string; sort: number;
  added_by: Role; created_at: number; updated_at: number; deleted_at: number | null;
}

export interface Task {
  id: string; title: string; notes: string; beat_id: string | null; assignee: Role | null;
  status: TaskStatus; due_on: string | null; done_at: number | null; auto_key: string | null;
  created_by: Role; created_at: number; updated_at: number; deleted_at: number | null;
}

export interface Idea {
  id: string; title: string; body: string; tags: string[]; status: IdeaStatus; beat_id: string | null;
  created_by: Role; created_at: number; updated_at: number; deleted_at: number | null;
}

export interface Release {
  id: string; title: string; kind: ReleaseKind; status: ReleaseStatus; release_date: string | null;
  notes: string; cover_file_id: string | null;
  created_by: Role; created_at: number; updated_at: number; deleted_at: number | null;
}

export interface Comment {
  id: string; target_type: 'beat' | 'file' | 'post' | 'idea' | 'release' | 'task'; target_id: string;
  parent_id: string | null; body: string; at_seconds: number | null; file_id: string | null;
  created_by: Role; created_at: number; deleted_at: number | null;
}

export interface Activity {
  id: number; at: number; by: Role; type: ActivityType; section: Section; text: string;
  ref_type: string | null; ref_id: string | null; meta: Record<string, unknown>;
}

export interface PlatformDef { id: string; label: string; aspect: '16:9' | '9:16'; limit?: number }

export interface State {
  me: Role;
  members: Member[];
  platforms: PlatformDef[];
  beats: Beat[];
  files: FileRec[];
  posts: Post[];
  links: Link[];
  tasks: Task[];
  ideas: Idea[];
  releases: Release[];
  comments: Comment[];
  activity: Activity[];
  seen: Record<string, number>;
  storage: { bytes: number; warnBytes: number; driver: string };
  now: number;
}

export interface TrashItem { kind: TrashKind; id: string; title: string; detail: string; deleted_at: number; size_bytes?: number }

export interface Op { id: string; type: string; args: Record<string, any> }

/** What the browser needs to send one file with TUS. */
export interface UploadTarget { endpoint: string; headers: Record<string, string>; metadata: Record<string, string>; chunkSize: number }
