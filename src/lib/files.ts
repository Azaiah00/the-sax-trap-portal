/** Signed URLs for playback and download, thumbnails, and the client-side zip. */
import { downloadZip } from 'client-zip';
import { useCallback, useEffect, useRef, useState } from 'react';
import { slotLabel } from '../../shared/brand';
import type { FileRec } from '../../shared/types';
import { api } from './api';
import { toast } from './toast';
import { saveBlob } from './util';

interface Signed { url: string; expiresAt: number }
const cache = new Map<string, Signed>();

/** A signed URL for one file, reused until a minute before it expires. */
export async function signedUrl(id: string, download = false, fresh = false): Promise<string> {
  const key = id + (download ? ':d' : '');
  const hit = cache.get(key);
  if (!fresh && hit && hit.expiresAt - Date.now() > 60_000) return hit.url;
  const r = await api<Signed>(`/files/${id}/url${download ? '?download=1' : ''}`);
  cache.set(key, r);
  return r.url;
}

/**
 * The src for an <audio> or <video>. Loaded on demand. Signed URLs last ten minutes, so when the
 * element reports an error (a range request after expiry) call refresh(): it swaps in a new URL
 * and the player restores its position.
 */
export function useMediaSrc(id: string | undefined, want: boolean) {
  const [url, setUrl] = useState<string>();
  const [error, setError] = useState('');
  const last = useRef(0);
  useEffect(() => { setUrl(undefined); setError(''); }, [id]);
  useEffect(() => {
    if (!id || !want || url) return;
    let off = false;
    signedUrl(id).then((u) => { if (!off) { last.current = Date.now(); setUrl(u); } }).catch((e) => { if (!off) setError(e?.message || 'Could not load the file.'); });
    return () => { off = true; };
  }, [id, want, url]);
  const refresh = useCallback(async () => {
    if (!id || Date.now() - last.current < 5000) return false; // a real decode error, not an expired link
    try { const u = await signedUrl(id, false, true); last.current = Date.now(); setUrl(u); return true; } catch (e: any) { setError(e?.message || 'Could not load the file.'); return false; }
  }, [id]);
  return { url, error, refresh };
}

/** Keep the first thumbnail URL per file for most of its life, so list images stay cached between refreshes. */
const thumbs = new Map<string, { url: string; at: number }>();
export function thumbOf(f?: FileRec | null): string | undefined {
  if (!f?.has_thumb) return undefined;
  const hit = thumbs.get(f.id);
  if (hit && Date.now() - hit.at < 40 * 60 * 1000) return hit.url;
  if (!f.thumb_url) return hit?.url;
  thumbs.set(f.id, { url: f.thumb_url, at: Date.now() });
  return f.thumb_url;
}

/** Only one audio or video plays at a time. */
let playing: HTMLMediaElement | null = null;
export function claimPlayback(el: HTMLMediaElement) {
  if (playing && playing !== el && !playing.paused) playing.pause();
  playing = el;
}

export async function downloadFile(f: FileRec) {
  try {
    const url = await signedUrl(f.id, true, true);
    const a = document.createElement('a');
    a.href = url; a.download = f.name; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
  } catch (e: any) { toast(e?.message || 'Download failed.', 'error'); }
}

const clean = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'files';

/** Zip in the browser. Streams straight to disk where the browser allows it, so a big beat never sits in memory. */
export async function downloadZipOf(files: FileRec[], zipName: string, onProgress?: (done: number, total: number) => void) {
  if (!files.length) return;
  const name = clean(zipName) + '.zip';
  let done = 0;
  const seen = new Set<string>();
  async function* entries() {
    for (const f of files) {
      const res = await fetch(await signedUrl(f.id, false, true));
      if (!res.ok || !res.body) throw new Error(`Could not fetch ${f.name}`);
      let p = `${clean(slotLabel(f.slot))}/${f.is_current ? '' : `v${f.version} `}${clean(f.name)}`;
      while (seen.has(p)) p = p.replace(/(\.[^.]*)?$/, ' (2)$1');
      seen.add(p);
      yield { name: p, input: res, size: f.size_bytes, lastModified: new Date(f.created_at) };
      done++; onProgress?.(done, files.length);
    }
  }
  const big = files.reduce((a, f) => a + f.size_bytes, 0) > 300 * 1024 * 1024;
  const picker = (window as any).showSaveFilePicker;
  if (big && picker) {
    let handle: any;
    try { handle = await picker({ suggestedName: name, types: [{ description: 'Zip', accept: { 'application/zip': ['.zip'] } }] }); } catch (e: any) { if (e?.name === 'AbortError') return; }
    if (handle) { await downloadZip(entries()).body!.pipeTo(await handle.createWritable()); toast('Download finished', 'success'); return; }
  }
  saveBlob(await downloadZip(entries()).blob(), name);
}
