import { useSyncExternalStore } from 'react';

export interface Toast { id: number; text: string; kind: 'info' | 'success' | 'error'; action?: { label: string; run: () => void } }
let toasts: Toast[] = [];
let n = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function toast(text: string, kind: Toast['kind'] = 'info', action?: Toast['action']) {
  const id = ++n;
  toasts = [...toasts.slice(-3), { id, text, kind, action }];
  emit();
  setTimeout(() => dismiss(id), kind === 'error' ? 7000 : 4000);
}
export function dismiss(id: number) { toasts = toasts.filter((t) => t.id !== id); emit(); }
export const useToasts = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => toasts);
