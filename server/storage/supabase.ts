/**
 * Supabase Storage adapter. This is the ONLY file that creates a Supabase client or reads the secret key.
 * The key can reach the whole project, so the client is used for Storage alone and every call goes
 * through bucket(), which is hard-wired to the one bucket named by STORAGE_BUCKET. No table, rpc or
 * other-bucket call exists here; tests/storage-guard.test.ts fails the build if one appears.
 */
import { createClient } from '@supabase/supabase-js';
import { CHUNK_SIZE, type Storage } from './index';

export function supabaseStorage(url: string, secretKey: string, bucketName: string): Storage {
  const client = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const bucket = () => client.storage.from(bucketName);
  // Direct storage host: https://<ref>.supabase.co -> https://<ref>.storage.supabase.co
  const u = new URL(url);
  const host = u.hostname.endsWith('.supabase.co') && !u.hostname.includes('.storage.') ? u.hostname.replace(/\.supabase\.co$/, '.storage.supabase.co') : u.host;
  const endpoint = `${u.protocol}//${host}/storage/v1/upload/resumable`;
  const fail = (what: string, error: { message?: string } | null) => new Error(`Storage ${what} failed: ${error?.message || 'unknown error'}`);

  return {
    kind: 'supabase',
    async createUpload(path, mime) {
      const { data, error } = await bucket().createSignedUploadUrl(path, { upsert: true });
      if (error || !data?.token) throw fail('sign upload', error);
      return {
        endpoint,
        headers: { 'x-signature': data.token, 'x-upsert': 'true' },
        metadata: { bucketName, objectName: path, contentType: mime || 'application/octet-stream', cacheControl: '3600' },
        chunkSize: CHUNK_SIZE,
      };
    },
    async confirm(path) {
      const { data, error } = await bucket().info(path);
      if (error || !data) return null;
      const size = Number((data as { size?: number }).size);
      return Number.isFinite(size) ? size : null;
    },
    async put(path, bytes, mime) {
      const { error } = await bucket().upload(path, bytes, { contentType: mime, upsert: true, cacheControl: '31536000' });
      if (error) throw fail('put', error);
    },
    async signDownload(path, { expiresIn, downloadName }) {
      const { data, error } = await bucket().createSignedUrl(path, expiresIn, downloadName ? { download: downloadName } : undefined);
      if (error || !data?.signedUrl) throw fail('sign download', error);
      return data.signedUrl;
    },
    async remove(paths) {
      for (let i = 0; i < paths.length; i += 100) {
        const { error } = await bucket().remove(paths.slice(i, i + 100));
        if (error) throw fail('remove', error);
      }
    },
  };
}
