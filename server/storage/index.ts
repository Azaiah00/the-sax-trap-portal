/** One storage interface, two adapters: Supabase Storage in production, a local folder in development. */
import type { UploadTarget } from '../../shared/types';

export const CHUNK_SIZE = 6 * 1024 * 1024; // Supabase resumable uploads need 6 MB parts
export const UPLOAD_TOKEN_TTL_S = 2 * 3600;
export const DOWNLOAD_TTL_S = 10 * 60;
export const THUMB_TTL_S = 60 * 60;

export interface Storage {
  kind: 'supabase' | 'local';
  /** Signed, resumable (TUS) upload target for exactly one object path. */
  createUpload(path: string, mime: string): Promise<UploadTarget>;
  /** Size in bytes of the stored object, or null when it does not exist. */
  confirm(path: string): Promise<number | null>;
  /** Store a small object (thumbnails) from the server. */
  put(path: string, bytes: Uint8Array, mime: string): Promise<void>;
  /** Short-lived URL for one object. With downloadName the browser saves it under that name. */
  signDownload(path: string, opts: { expiresIn: number; downloadName?: string }): Promise<string>;
  remove(paths: string[]): Promise<void>;
}

/** Object paths are built here from ids, never taken from a request. */
export function objectPath(owner_type: string, owner_id: string | null, slot: string, fileId: string, safeFileName: string): string {
  return `${owner_type}s/${owner_id ?? 'shared'}/${slot}/${fileId}-${safeFileName}`;
}
export const thumbPath = (fileId: string) => `thumbs/${fileId}.jpg`;
