/** Things that can be opened from anywhere: the add-beat sheet and search. */
import { useSyncExternalStore } from 'react';

interface Sheets { addBeat: null | { files: File[] }; search: boolean; tour: boolean }
let s: Sheets = { addBeat: null, search: false, tour: false };
const subs = new Set<() => void>();
const set = (p: Partial<Sheets>) => { s = { ...s, ...p }; subs.forEach((f) => f()); };
export const useSheets = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => s);
export const openAddBeat = (files: File[] = []) => set({ addBeat: { files } });
export const closeAddBeat = () => set({ addBeat: null });
export const openSearch = () => set({ search: true });
export const closeSearch = () => set({ search: false });
export const startTour = () => set({ tour: true });
export const endTour = () => set({ tour: false });
