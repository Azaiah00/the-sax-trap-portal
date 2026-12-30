/**
 * Upload queue. Each file: ask the server for a signed upload target, send the bytes straight to
 * storage with TUS in 6 MB parts (retries, resume after a dropped connection), then tell the server
 * it is complete together with the thumbnail and media details made in the browser meanwhile.
 * The same code runs against Supabase Storage in production and the local TUS server in development.
 */
import { useSyncExternalStore } from 'react';
import * as tus from 'tus-js-client';
import { MAX_FILE_BYTES } from '../../shared/brand';
import { kindOf, planChunks } from '../../shared/pipeline';
import type { FileRec, OwnerType, Slot, UploadTarget } from '../../shared/types';
import { api, ApiError } from './api';
import { blobToBase64, makeMedia, type MediaInfo } from './media';
import { store } from './store';
import { toast } from './toast';
import { mimeOf, uuid } from './util';

export interface Job {
  id: string; name: string; size: number; sent: number; parts: number;
  status: 'queued' | 'uploading' | 'paused' | 'saving' | 'done' | 'error';
  error?: string; note?: string; owner_id: string | null; slot: Slot;
}
interface Live extends Job { file: File; owner_type: OwnerType; tus?: tus.Upload; tokenAt: number; done: (f: FileRec | null) => void; media: Promise<MediaInfo>; restarts: number }

const TOKEN_REFRESH_MS = 100 * 60 * 1000; // upload tokens last 2 hours: renew at 100 minutes
const MAX_PARALLEL = 2;
let jobs: Live[] = [];
let view: Job[] = [];
const subs = new Set<() => void>();
function emit() {
  view = jobs.map(({ id, name, size, sent, parts, status, error, note, owner_id, slot }) => ({ id, name, size, sent, parts, status, error, note, owner_id, slot }));
  subs.forEach((f) => f());
}
export const useJobs = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => view);
export const activeUploads = () => jobs.filter((j) => j.status !== 'done' && j.status !== 'error').length;

export function clearDone() { jobs = jobs.filter((j) => j.status !== 'done'); emit(); }
export function cancelJob(id: string) {
  const j = jobs.find((x) => x.id === id);
  if (!j) return;
  j.tus?.abort(true).catch(() => {});
  jobs = jobs.filter((x) => x.id !== id);
  j.done(null);
  emit(); pump();
}
export function retryJob(id: string) {
  const j = jobs.find((x) => x.id === id);
  if (!j || (j.status !== 'error' && j.status !== 'paused')) return;
  j.error = undefined; j.note = undefined; j.restarts = 0;
  if (j.tus) { j.status = 'uploading'; emit(); resume(j); } else { j.status = 'queued'; emit(); pump(); }
}

/** Queue one file. Resolves with the stored file, or null when it failed or was cancelled. */
export function enqueueUpload(file: File, target: { owner_type: OwnerType; owner_id: string | null; slot: Slot }, opts: { media?: Promise<MediaInfo> } = {}): Promise<FileRec | null> {
  if (file.size > MAX_FILE_BYTES) { toast(`${file.name} is over 5 GB.`, 'error'); return Promise.resolve(null); }
  if (!file.size) { toast(`${file.name} is empty.`, 'error'); return Promise.resolve(null); }
  return new Promise((done) => {
    jobs.push({
      id: uuid(), name: file.name, size: file.size, sent: 0, parts: planChunks(file.size, 6 * 1024 * 1024).length, status: 'queued',
      owner_id: target.owner_id, slot: target.slot, owner_type: target.owner_type, file, tokenAt: 0, done, restarts: 0,
      media: opts.media || makeMedia(file, kindOf(file.name, file.type), file.name),
    });
    emit(); pump();
  });
}

function pump() {
  while (jobs.filter((j) => j.status === 'uploading' || j.status === 'saving').length < MAX_PARALLEL) {
    const next = jobs.find((j) => j.status === 'queued');
    if (!next) return;
    start(next);
  }
}

const requestTarget = (j: Live) =>
  api<{ file: FileRec; upload: UploadTarget | null }>('/files', { method: 'POST', json: { id: j.id, owner_type: j.owner_type, owner_id: j.owner_id, slot: j.slot, name: j.name, size: j.size, mime: mimeOf(j.file) } });

function fail(j: Live, msg: string) { j.status = 'error'; j.error = msg; emit(); j.done(null); toast(`${j.name}: ${msg}`, 'error'); pump(); }
/**
 * Paused uploads restart on the browser's "online" event. A request can also fail while the browser still
 * says it is online (a wifi blip, a server restart): no event follows that, so try again on a timer.
 */
const waits = new WeakMap<object, number>();
function pause(j: Live) {
  j.status = 'paused'; j.note = 'Waiting for the connection'; emit(); pump();
  const n = waits.get(j) ?? 0;
  waits.set(j, n + 1);
  setTimeout(() => { if (j.status === 'paused' && navigator.onLine) resume(j); }, Math.min(30000, 4000 * 2 ** Math.min(n, 3)));
}

async function start(j: Live) {
  j.status = 'uploading'; emit();
  let t: UploadTarget | null;
  try { t = (await requestTarget(j)).upload; } catch (e: any) {
    if (e instanceof ApiError && e.isNetwork) return pause(j);
    return fail(j, e?.message || 'Could not start the upload.');
  }
  if (!t) return finish(j); // the server already has this file
  j.tokenAt = Date.now();
  j.tus = new tus.Upload(j.file, {
    endpoint: t.endpoint, headers: t.headers, metadata: t.metadata, chunkSize: t.chunkSize,
    retryDelays: [0, 1000, 3000, 5000, 10000, 20000],
    uploadDataDuringCreation: true, storeFingerprintForResuming: false, removeFingerprintOnSuccess: true,
    onBeforeRequest: () => { if (Date.now() - j.tokenAt > TOKEN_REFRESH_MS) renew(j).catch(() => {}); },
    onShouldRetry: (err) => {
      const s = (err as tus.DetailedError).originalResponse?.getStatus() ?? 0;
      if (s === 401 || s === 403) return false; // signature expired: handled in onError with a fresh token
      return !s || s >= 500 || s === 409 || s === 423 || s === 429;
    },
    onProgress: (sent) => { if (sent > j.sent) waits.delete(j); j.sent = sent; if (j.status !== 'uploading') { j.status = 'uploading'; j.note = undefined; } emit(); },
    onError: (err) => { onTusError(j, err as tus.DetailedError); },
    onSuccess: () => { finish(j); },
  });
  j.tus.start();
}

async function renew(j: Live) {
  j.tokenAt = Date.now();
  const r = await requestTarget(j);
  if (r.upload && j.tus) j.tus.options.headers = r.upload.headers;
}

async function onTusError(j: Live, err: tus.DetailedError) {
  const s = err.originalResponse?.getStatus() ?? 0;
  if (!navigator.onLine || !s) return pause(j); // resumes by itself when the connection returns
  if ((s === 401 || s === 403) && j.restarts < 3) {
    j.restarts++;
    try { await renew(j); return resume(j); } catch { /* fall through */ }
  }
  if ((s === 404 || s === 410) && j.restarts < 3) {
    // storage would not continue this upload: start this file again
    j.restarts++; j.sent = 0; j.note = 'Storage could not resume. Starting this file again.'; j.tus = undefined; emit();
    return start(j);
  }
  fail(j, s === 413 ? 'The file is too large for storage.' : 'The upload stopped. Tap retry to continue.');
}

function resume(j: Live) { if (j.tus) { j.status = 'uploading'; j.note = undefined; emit(); j.tus.start(); } else start(j); }

async function finish(j: Live) {
  j.status = 'saving'; j.sent = j.size; emit();
  const m = await Promise.race([j.media, new Promise<MediaInfo>((r) => setTimeout(() => r({}), 25000))]).catch(() => ({} as MediaInfo));
  const meta = { duration_s: m.duration_s, width: m.width, height: m.height, aspect: m.aspect, peaks: m.peaks, thumb: m.thumb ? await blobToBase64(m.thumb).catch(() => undefined) : undefined };
  const opId = uuid();
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await api<{ file: FileRec }>(`/files/${j.id}/complete`, { method: 'POST', json: { opId, meta } });
      j.status = 'done'; emit();
      j.done(r.file);
      store.load();
      pump();
      return;
    } catch (e: any) {
      if (e instanceof ApiError && (e.isNetwork || e.code === 'not_uploaded') && attempt < 8) { await new Promise((r) => setTimeout(r, 1500 * (attempt + 1))); continue; }
      return fail(j, e?.message || 'Could not save the file.');
    }
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { for (const j of jobs) if (j.status === 'paused') resume(j); });
  window.addEventListener('offline', () => { for (const j of jobs) if (j.status === 'uploading') { j.note = 'Waiting for the connection'; } emit(); });
  window.addEventListener('beforeunload', (e) => { if (activeUploads()) { e.preventDefault(); e.returnValue = ''; } });
}
