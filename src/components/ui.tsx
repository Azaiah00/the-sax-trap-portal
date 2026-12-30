import { AlertCircle, Check, CheckCircle2, Copy, Info, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { INITIALS, NAMES, statusLabel } from '../../shared/brand';
import type { Beat, FileRec, Role } from '../../shared/types';
import { thumbOf } from '../lib/files';
import { dismiss, toast, useToasts } from '../lib/toast';
import { cls, copyText } from '../lib/util';

// ---------- modal ----------
export function Modal({ title, onClose, children, foot, wide, top }: { title: string; onClose: () => void; children: ReactNode; foot?: ReactNode; wide?: boolean; top?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current!;
    const first = el.querySelector<HTMLElement>('[autofocus], input:not([type=hidden]), textarea, select') || el.querySelector<HTMLElement>('button');
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      if (e.key === 'Tab') {
        const f = [...el.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), textarea, select, [tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    };
    document.addEventListener('keydown', onKey, true);
    const o = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey, true); document.body.style.overflow = o; prev?.focus?.(); };
  }, []); // eslint-disable-line
  return (
    <div className={cls('scrim', top && 'top')} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={cls('modal', wide && 'wide')} role="dialog" aria-modal="true" aria-labelledby={id} ref={ref}>
        <div className="modal-head">
          <h2 id={id}>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X /></button>
        </div>
        <div className="modal-body">{children}</div>
        {foot && <div className="modal-foot">{foot}</div>}
      </div>
    </div>
  );
}

// ---------- confirm / prompt ----------
interface Ask { kind: 'confirm' | 'prompt' | 'choose'; options?: { id: string; label: string; hint?: string }[]; title: string; body?: string; yes: string; danger?: boolean; label?: string; value?: string; multiline?: boolean; placeholder?: string; resolve: (v: any) => void }
let asks: Ask[] = [];
const askSubs = new Set<() => void>();
const askEmit = () => askSubs.forEach((f) => f());
export const confirmDialog = (o: { title: string; body?: string; yes?: string; danger?: boolean }) =>
  new Promise<boolean>((resolve) => { asks = [...asks, { kind: 'confirm', yes: 'Confirm', ...o, resolve }]; askEmit(); });
export const promptDialog = (o: { title: string; body?: string; yes?: string; label?: string; value?: string; multiline?: boolean; placeholder?: string }) =>
  new Promise<string | null>((resolve) => { asks = [...asks, { kind: 'prompt', yes: 'Save', ...o, resolve }]; askEmit(); });

export const chooseDialog = (o: { title: string; body?: string; options: { id: string; label: string; hint?: string }[] }) =>
  new Promise<string | null>((resolve) => { asks = [...asks, { kind: 'choose', yes: '', ...o, resolve }]; askEmit(); });

export function DialogHost() {
  const list = useSyncExternalStore((f) => { askSubs.add(f); return () => { askSubs.delete(f); }; }, () => asks);
  const a = list[0];
  const [val, setVal] = useState('');
  useEffect(() => { setVal(a?.value || ''); }, [a]);
  if (!a) return null;
  const close = (v: any) => { asks = asks.slice(1); askEmit(); a.resolve(v); };
  const cancel = () => close(a.kind === 'confirm' ? false : null);
  const ok = () => close(a.kind === 'confirm' ? true : val);
  if (a.kind === 'choose') return (
    <Modal title={a.title} onClose={cancel} top foot={<button className="btn ghost" onClick={cancel}>Cancel</button>}>
      {a.body && <p className="muted">{a.body}</p>}
      <div className="stack sm">
        {a.options!.map((o) => <button key={o.id} className="btn ghost block" onClick={() => close(o.id)} data-testid={`choose-${o.id}`}>{o.label}</button>)}
      </div>
    </Modal>
  );
  return (
    <Modal title={a.title} onClose={cancel} top foot={<>
      <button className="btn ghost" onClick={cancel}>Cancel</button>
      <button className={cls('btn', a.danger && 'danger')} onClick={ok} disabled={a.kind === 'prompt' && !val.trim()} data-testid="dialog-ok">{a.yes}</button>
    </>}>
      {a.body && <p className="muted">{a.body}</p>}
      {a.kind === 'prompt' && (
        <label className="field"><span>{a.label || 'Value'}</span>
          {a.multiline
            ? <textarea className="textarea" value={val} placeholder={a.placeholder} onChange={(e) => setVal(e.target.value)} autoFocus />
            : <input className="input" value={val} placeholder={a.placeholder} onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && val.trim()) ok(); }} autoFocus />}
        </label>
      )}
    </Modal>
  );
}

export function Toasts() {
  const list = useToasts();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={cls('toast', t.kind)}>
          {t.kind === 'error' ? <AlertCircle /> : t.kind === 'success' ? <CheckCircle2 /> : <Info />}
          <span className="grow wrap-any">{t.text}</span>
          {t.action && <button className="btn small ghost" onClick={() => { t.action!.run(); dismiss(t.id); }}>{t.action.label}</button>}
          <button className="icon-btn small" onClick={() => dismiss(t.id)} aria-label="Dismiss"><X /></button>
        </div>
      ))}
    </div>
  );
}

// ---------- small pieces ----------
export function Avatar({ who, me, small }: { who: Role; me?: boolean; small?: boolean }) {
  return <span className={cls('avatar', small && 'sm', me && 'me')} title={NAMES[who]} aria-label={NAMES[who]}>{INITIALS[who]}</span>;
}
export function StatusPill({ beat, large }: { beat: Pick<Beat, 'status' | 'changes_requested_at'>; large?: boolean }) {
  const changes = beat.status === 'in_visuals' && !!beat.changes_requested_at;
  return <span className={cls('pill', large && 'lg', changes ? 'st-changes' : `st-${beat.status}`)} data-testid="status-pill">{changes ? 'Changes requested' : statusLabel(beat.status)}</span>;
}
export function Pill({ children, tone, large }: { children: ReactNode; tone?: string; large?: boolean }) {
  return <span className={cls('pill', large && 'lg', tone && `st-${tone}`)}>{children}</span>;
}
/** The one continuous neon line. Decorative. */
export function Neon() {
  return <svg className="neon" viewBox="0 0 220 10" preserveAspectRatio="none" aria-hidden="true"><path pathLength={1} d="M2 6 C 30 6, 38 2, 60 5 S 96 9, 120 5 S 170 2, 218 5" /></svg>;
}
export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-head">
      <div className="grow">
        <h1 className="display outline">{title}</h1>
        <Neon />
        {sub && <p>{sub}</p>}
      </div>
      {children && <div className="actions">{children}</div>}
    </header>
  );
}
export function SectionTitle({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="section-title"><h2>{title}</h2>{children}</div>;
}
/** Line-art saxophone bell for empty states: one continuous stroke, in the spirit of the logo's line. */
export function Empty({ title, children, action, slim }: { title: string; children?: ReactNode; action?: ReactNode; slim?: boolean }) {
  return (
    <div className={cls('empty', slim && 'slim')}>
      {!slim && (
        <svg className="sax" viewBox="0 0 64 84" aria-hidden="true">
          <path d="M40 4 L46 4 L43 10 L43 46 C43 62 36 72 25 72 C15 72 8 65 8 56 C8 49 12 44 18 44 C24 44 27 48 27 53 C27 57 24 60 21 60" />
          <circle cx="36" cy="22" r="1.6" /><circle cx="36" cy="31" r="1.6" /><circle cx="36" cy="40" r="1.6" />
        </svg>
      )}
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
export function Tabs<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: { id: T; label: string; count?: number }[]; label: string }) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {items.map((i) => (
        <button key={i.id} role="tab" aria-selected={value === i.id} className={cls(value === i.id && 'on')} onClick={() => onChange(i.id)}>
          {i.label}{i.count != null && <span className="count">{i.count}</span>}
        </button>
      ))}
    </div>
  );
}
export function Seg<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: { id: T; label: ReactNode; title?: string }[]; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {items.map((i) => <button key={i.id} className={cls(value === i.id && 'on')} aria-pressed={value === i.id} title={i.title} onClick={() => onChange(i.id)}>{i.label}</button>)}
    </div>
  );
}
export function Progress({ value }: { value: number }) {
  return <div className="progress" role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} /></div>;
}
export function CopyBtn({ text, label, what, small = true, ghost = true, icon }: { text: string; label?: string; what?: string; small?: boolean; ghost?: boolean; icon?: boolean }) {
  const [done, setDone] = useState(false);
  const run = async () => {
    if (await copyText(text)) { setDone(true); toast(`${what || 'Copied'}${what ? ' copied' : ''}`, 'success'); setTimeout(() => setDone(false), 1600); }
    else toast('Could not copy. Select the text and copy it by hand.', 'error');
  };
  if (icon) return <button className="icon-btn small" onClick={run} aria-label={label || `Copy ${what || ''}`} title={label || `Copy ${what || ''}`}>{done ? <Check /> : <Copy />}</button>;
  return <button className={cls('btn', small && 'small', ghost && 'ghost')} onClick={run}>{done ? <Check /> : <Copy />}{label || 'Copy'}</button>;
}
export function Cover({ file, size = 'sm', title }: { file?: FileRec | null; size?: 'xs' | 'sm' | 'md' | 'lg' | 'fill'; title?: string }) {
  const url = thumbOf(file);
  return (
    <span className={cls('cover', size !== 'fill' && size)}>
      {url ? <img src={url} alt={title ? `Cover for ${title}` : ''} loading="lazy" decoding="async" /> : <span className="mono-st" aria-hidden="true">ST</span>}
    </span>
  );
}
export function Tags({ items }: { items: string[] }) {
  if (!items.length) return null;
  return <span className="tag-row">{items.map((t) => <span className="chip sm" key={t}>{t}</span>)}</span>;
}
/** Comma or Enter separated tags in a plain input. */
export function TagInput({ value, onChange, placeholder, id }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string; id?: string }) {
  const [text, setText] = useState(value.join(', '));
  useEffect(() => { setText((t) => (parse(t).join('|') === value.join('|') ? t : value.join(', '))); }, [value]);
  return <input id={id} className="input" value={text} placeholder={placeholder} onChange={(e) => { setText(e.target.value); onChange(parse(e.target.value)); }} />;
}
const parse = (s: string) => [...new Set(s.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean))].slice(0, 20);

/** File drop target: adds a class while a file is dragged over it. */
export function useDrop(onFiles: (files: File[]) => void) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const has = (e: React.DragEvent) => [...(e.dataTransfer?.types || [])].includes('Files');
  return {
    over,
    props: {
      onDragEnter: (e: React.DragEvent) => { if (!has(e)) return; e.preventDefault(); depth.current++; setOver(true); },
      onDragOver: (e: React.DragEvent) => { if (has(e)) e.preventDefault(); },
      onDragLeave: (e: React.DragEvent) => { if (!has(e)) return; depth.current = Math.max(0, depth.current - 1); if (!depth.current) setOver(false); },
      onDrop: (e: React.DragEvent) => { if (!has(e)) return; e.preventDefault(); e.stopPropagation(); depth.current = 0; setOver(false); const f = [...e.dataTransfer.files]; if (f.length) onFiles(f); },
    },
  };
}
/** A button that opens the file picker. */
export function PickFiles({ onFiles, children, multiple, accept, className = 'btn small ghost', testid, label }: { onFiles: (f: File[]) => void; children: ReactNode; multiple?: boolean; accept?: string; className?: string; testid?: string; label?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={ref} type="file" hidden multiple={multiple} accept={accept} data-testid={testid} onChange={(e) => { const f = [...(e.target.files || [])]; e.target.value = ''; if (f.length) onFiles(f); }} />
      <button type="button" className={className} aria-label={label} title={label} onClick={() => ref.current?.click()}>{children}</button>
    </>
  );
}
