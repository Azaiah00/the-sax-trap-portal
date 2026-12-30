/**
 * Client state. The server is the source of truth: one snapshot (GET /api/state), refreshed after
 * every write, every 25 seconds, and when the tab comes back. Writes go through a small queue:
 * each carries its own op id, so a retry after a dropped connection is never applied twice.
 * Simple actions pass an optimistic patch that shows at once and is replaced by the next snapshot.
 */
import { useMemo, useSyncExternalStore } from 'react';
import type { Beat, FileRec, Role, Section, State } from '../../shared/types';
import { api, ApiError, auth } from './api';
import { toast } from './toast';
import { uuid } from './util';

interface Queued { id: string; type: string; args: Record<string, unknown>; resolve?: (ok: boolean) => void }
interface S { state: State | null; loadError: string; sync: 'idle' | 'saving' | 'offline'; pending: number }

const QUEUE_KEY = 'stp.queue';
let queue: Queued[] = (() => { try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch { return []; } })();
const saveQueue = () => { try { localStorage.setItem(QUEUE_KEY, JSON.stringify(queue.map(({ id, type, args }) => ({ id, type, args })))); } catch { /* quota */ } };

let s: S = { state: null, loadError: '', sync: 'idle', pending: queue.length };
const listeners = new Set<() => void>();
const set = (patch: Partial<S>) => { s = { ...s, ...patch }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

let flushing = false, backoff = 0, timer: ReturnType<typeof setTimeout> | undefined, loading: Promise<void> | null = null;

async function flush() {
  if (flushing || !queue.length || !auth.token) return;
  flushing = true; clearTimeout(timer);
  set({ sync: 'saving' });
  while (queue.length) {
    const op = queue[0];
    try {
      await api('/op', { method: 'POST', json: { op: { id: op.id, type: op.type, args: op.args } } });
      queue.shift(); saveQueue(); backoff = 0;
      op.resolve?.(true);
    } catch (e: any) {
      if (e instanceof ApiError && e.isNetwork) {
        backoff = Math.min(30000, backoff ? backoff * 2 : 2000);
        flushing = false;
        set({ sync: 'offline', pending: queue.length });
        timer = setTimeout(flush, backoff);
        return;
      }
      queue.shift(); saveQueue();
      if (!(e instanceof ApiError && e.status === 401)) toast(e?.message || 'That did not work.', 'error');
      op.resolve?.(false);
    }
    set({ pending: queue.length });
  }
  flushing = false;
  set({ sync: 'idle', pending: 0 });
  await store.load();
}

export const store = {
  get: () => s,
  subscribe,

  load(): Promise<void> {
    if (!auth.token) return Promise.resolve();
    if (loading) return loading;
    loading = (async () => {
      try {
        const state = await api<State>('/state');
        // a write is still on its way: keep what is on screen until it lands
        if (!queue.length || !s.state) set({ state, loadError: '', sync: queue.length ? s.sync : 'idle' });
      } catch (e: any) {
        if (e instanceof ApiError && e.status === 401) return;
        if (!s.state) set({ loadError: e?.message || 'Could not load.' });
        else if (e instanceof ApiError && e.isNetwork) set({ sync: 'offline' });
      } finally { loading = null; }
    })();
    return loading;
  },

  reset() { queue = []; saveQueue(); set({ state: null, loadError: '', sync: 'idle', pending: 0 }); },

  /** Send one write. Resolves true when the server applied it, false when it refused. */
  act(type: string, args: Record<string, unknown> = {}, optimistic?: (st: State) => State): Promise<boolean> {
    if (optimistic && s.state) { try { set({ state: optimistic(s.state) }); } catch { /* the snapshot will correct it */ } }
    return new Promise((resolve) => {
      queue.push({ id: uuid(), type, args, resolve });
      saveQueue();
      set({ pending: queue.length });
      flush();
    });
  },

  retry() { backoff = 0; flush(); store.load(); },
};

if (typeof window !== 'undefined') {
  setInterval(() => { if (document.visibilityState === 'visible' && auth.token && !queue.length) store.load(); }, 25000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && auth.token) { flush(); store.load(); } });
  window.addEventListener('online', () => { backoff = 0; flush(); store.load(); });
  window.addEventListener('offline', () => set({ sync: 'offline' }));
}

export function useStore<T>(sel: (x: S) => T): T { return useSyncExternalStore(subscribe, () => sel(s)); }
export const useAppState = () => useStore((x) => x.state!) as State;
export const useMe = () => useStore((x) => x.state?.me ?? auth.role) as Role;
export const act = store.act;

// ---------- small optimistic helpers ----------
export const patchBeat = (id: string, patch: Partial<Beat>) => (st: State): State => ({ ...st, beats: st.beats.map((b) => (b.id === id ? { ...b, ...patch } : b)) });
export const patchList = <K extends 'posts' | 'links' | 'tasks' | 'ideas' | 'releases'>(key: K, id: string, patch: Partial<State[K][number]>) => (st: State): State =>
  ({ ...st, [key]: (st[key] as any[]).map((x) => (x.id === id ? { ...x, ...patch } : x)) });
export const dropFrom = <K extends 'beats' | 'files' | 'posts' | 'links' | 'tasks' | 'ideas' | 'releases' | 'comments'>(key: K, id: string) => (st: State): State =>
  ({ ...st, [key]: (st[key] as any[]).filter((x) => x.id !== id) });

// ---------- selectors ----------
export function useIndex() {
  const st = useAppState();
  return useMemo(() => {
    const files = new Map(st.files.map((f) => [f.id, f]));
    const beats = new Map(st.beats.map((b) => [b.id, b]));
    const byBeat = new Map<string, FileRec[]>();
    for (const f of st.files) if (f.owner_type === 'beat' && f.owner_id) { const l = byBeat.get(f.owner_id); if (l) l.push(f); else byBeat.set(f.owner_id, [f]); }
    const cur = (beatId: string, slot: string) => byBeat.get(beatId)?.find((f) => f.slot === slot && f.is_current);
    return { files, beats, byBeat, cur, platform: (id: string) => st.platforms.find((p) => p.id === id) };
  }, [st.files, st.beats, st.platforms]);
}

export async function markSeen(section: Section) {
  if (!auth.token) return;
  try { await api('/seen', { method: 'POST', json: { section } }); } catch { /* not important */ }
}
