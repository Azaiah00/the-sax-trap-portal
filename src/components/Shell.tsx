import { CheckCircle2, CircleHelp, CloudOff, Loader2, LogOut, Menu, Plus, RotateCw, Search as SearchIcon, UploadCloud, X, XCircle } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { NAMES } from '../../shared/brand';
import type { Section } from '../../shared/types';
import { auth } from '../lib/api';
import { queueBuckets, unread } from '../lib/derive';
import { openAddBeat, openSearch, startTour, useSheets } from '../lib/sheets';
import { markSeen, store, useAppState, useStore } from '../lib/store';
import { cancelJob, clearDone, retryJob, useJobs } from '../lib/upload';
import { cls, fmtBytes } from '../lib/util';
import AddBeat from './AddBeat';
import { NAV, TABS, type NavItem } from './nav';
import Search from './Search';
import Tour from './Tour';
import { Avatar, Modal, Progress } from './ui';

function useBadges(): Partial<Record<Section, number>> {
  const st = useAppState();
  const out: Partial<Record<Section, number>> = {};
  for (const n of NAV) if (!['home', 'queue', 'brand', 'trash', 'activity', 'calendar'].includes(n.id)) out[n.id] = unread(st, n.id);
  out.queue = queueBuckets(st).waiting.length;
  return out;
}

function signOut() { store.reset(); auth.clear(); }

function Item({ n, badge, onClick }: { n: NavItem; badge?: number; onClick?: () => void }) {
  return (
    <NavLink to={n.to} end={n.to === '/'} className={({ isActive }) => cls('nav-item', isActive && 'active')} onClick={onClick} data-tour={n.id} data-testid={`nav-${n.id}`}>
      <n.icon aria-hidden="true" /><span className="grow">{n.label}</span>
      {badge ? <span className="nav-badge" aria-label={`${badge} new`}>{badge > 99 ? '99' : badge}</span> : null}
    </NavLink>
  );
}

function Rail() {
  const st = useAppState();
  const badges = useBadges();
  return (
    <aside className="rail">
      <NavLink to="/" className="rail-logo" aria-label="The Sax Trap, home"><img src="/brand/wordmark-small.webp" alt="The Sax Trap" width={420} height={76} /></NavLink>
      <nav className="stack" style={{ gap: 2 }} aria-label="Sections">
        {NAV.map((n) => <Item key={n.id} n={n} badge={badges[n.id]} />)}
      </nav>
      <div className="rail-foot stack sm">
        <button className="nav-item" onClick={startTour}><CircleHelp aria-hidden="true" /><span className="grow">Show me around</span></button>
        <div className="who">
          <Avatar who={st.me} me />
          <div className="grow"><div className="ellipsis" style={{ fontWeight: 600, lineHeight: 1.2 }}>{NAMES[st.me]}</div><div className="tiny muted">Signed in</div></div>
          <button className="icon-btn small" onClick={signOut} aria-label="Sign out" title="Sign out" data-testid="sign-out"><LogOut /></button>
        </div>
      </div>
    </aside>
  );
}

function TopBar() {
  const sync = useStore((s) => s.sync);
  const jobs = useJobs();
  const active = jobs.filter((j) => j.status !== 'done' && j.status !== 'error').length;
  return (
    <header className="topbar">
      <NavLink to="/" className="mobile-logo" aria-label="The Sax Trap, home"><img src="/brand/wordmark-small.webp" alt="The Sax Trap" width={420} height={76} /></NavLink>
      <button className="search-btn" onClick={openSearch} data-testid="open-search" data-tour="search">
        <SearchIcon size={17} strokeWidth={1.5} aria-hidden="true" /><span>Search beats, links, ideas, files</span><kbd>/</kbd>
      </button>
      <span className="grow" />
      {active > 0 && <span className="data" aria-live="polite"><UploadCloud size={16} strokeWidth={1.5} />{active}</span>}
      <span className={cls('sync-dot', sync !== 'idle' && sync)} role="status" aria-label={sync === 'idle' ? 'All changes saved' : sync === 'saving' ? 'Saving' : 'Offline'} title={sync === 'idle' ? 'All changes saved' : sync === 'saving' ? 'Saving' : 'Offline'} />
      <button className="btn small" onClick={() => openAddBeat()} data-testid="add-beat" data-tour="add"><Plus />Add beat</button>
    </header>
  );
}

function TabBar() {
  const badges = useBadges();
  const [more, setMore] = useState(false);
  const loc = useLocation();
  const st = useAppState();
  const inMore = !TABS.some((id) => { const n = NAV.find((x) => x.id === id)!; return n.to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(n.to); });
  const moreBadge = NAV.filter((n) => !TABS.includes(n.id)).reduce((a, n) => a + (badges[n.id] || 0), 0);
  return (
    <>
      <nav className="tabbar" aria-label="Sections">
        {TABS.map((id) => {
          const n = NAV.find((x) => x.id === id)!;
          return (
            <NavLink key={id} to={n.to} end={n.to === '/'} className={({ isActive }) => cls(isActive && 'active')} data-tour={`m-${id}`} data-testid={`tab-${id}`}>
              <n.icon aria-hidden="true" /><span>{n.short}</span>
              {badges[id] ? <span className="nav-badge">{badges[id]! > 99 ? '99' : badges[id]}</span> : null}
            </NavLink>
          );
        })}
        <button className={cls(inMore && 'active')} onClick={() => setMore(true)} data-testid="tab-more" data-tour="m-more" aria-haspopup="dialog">
          <Menu aria-hidden="true" /><span>More</span>{moreBadge ? <span className="nav-badge">{moreBadge > 99 ? '99' : moreBadge}</span> : null}
        </button>
      </nav>
      {more && (
        <Modal title="More" onClose={() => setMore(false)}>
          <nav className="stack" style={{ gap: 2 }} aria-label="More sections">
            {NAV.filter((n) => !TABS.includes(n.id)).map((n) => <Item key={n.id} n={n} badge={badges[n.id]} onClick={() => setMore(false)} />)}
          </nav>
          <hr className="sep" />
          <button className="nav-item" onClick={() => { setMore(false); startTour(); }}><CircleHelp aria-hidden="true" /><span className="grow">Show me around</span></button>
          <div className="who">
            <Avatar who={st.me} me />
            <div className="grow"><div style={{ fontWeight: 600, lineHeight: 1.2 }}>{NAMES[st.me]}</div><div className="tiny muted">Signed in</div></div>
            <button className="btn small ghost" onClick={signOut}><LogOut />Sign out</button>
          </div>
        </Modal>
      )}
    </>
  );
}

function UploadTray() {
  const jobs = useJobs();
  if (!jobs.length) return null;
  const allDone = jobs.every((j) => j.status === 'done');
  return (
    <div className="card upload-tray" data-testid="upload-tray" aria-live="polite">
      <div className="row between">
        <span className="label">{allDone ? 'Uploads finished' : 'Uploading'}</span>
        {jobs.some((j) => j.status === 'done') && <button className="btn small quiet" onClick={clearDone}>Clear finished</button>}
      </div>
      {jobs.map((j) => (
        <div className="job" key={j.id} data-testid="job" data-status={j.status}>
          <div className="row">
            {j.status === 'done' ? <CheckCircle2 style={{ color: 'var(--ok)' }} /> : j.status === 'error' ? <XCircle className="hot" /> : j.status === 'paused' ? <CloudOff className="hot" /> : <Loader2 className="spin" />}
            <span className="grow ellipsis">{j.name}</span>
            <span className="data">{j.status === 'done' ? fmtBytes(j.size) : j.status === 'saving' ? 'Saving' : `${Math.floor((j.sent / j.size) * 100)}%`}</span>
            {(j.status === 'error' || j.status === 'paused') && <button className="icon-btn small" onClick={() => retryJob(j.id)} aria-label={`Retry ${j.name}`}><RotateCw /></button>}
            {j.status !== 'done' && j.status !== 'saving' && <button className="icon-btn small" onClick={() => cancelJob(j.id)} aria-label={`Cancel ${j.name}`}><X /></button>}
          </div>
          {j.status !== 'done' && <Progress value={j.sent / j.size} />}
          {(j.error || j.note) && <span className="tiny muted">{j.error || j.note}</span>}
          {!j.error && !j.note && j.status === 'uploading' && j.parts > 1 && <span className="tiny muted mono">{fmtBytes(j.sent)} of {fmtBytes(j.size)}, in {j.parts} parts</span>}
        </div>
      ))}
    </div>
  );
}

function OfflineBar() {
  const sync = useStore((s) => s.sync);
  const pending = useStore((s) => s.pending);
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  if (online && sync !== 'offline') return null;
  return (
    <div className="offline-bar" role="status" data-testid="offline-bar">
      <CloudOff />
      <span>{online ? 'Cannot reach the portal.' : 'You are offline.'} {pending ? `${pending} change${pending === 1 ? '' : 's'} will be saved when the connection is back.` : 'What you see may be out of date.'}</span>
      <button className="btn small ghost" onClick={() => store.retry()}>Retry</button>
    </div>
  );
}

/**
 * Marks a section as seen and returns the time it was last seen BEFORE this visit,
 * so pages can badge what the other person added since then.
 */
export function useSeen(section: Section): number {
  const st = useAppState();
  const before = useRef<number | null>(null);
  if (before.current === null) before.current = st.seen[section] || 0;
  useEffect(() => { markSeen(section).then(() => store.load()); }, [section]);
  return before.current;
}
export function NewBadge({ at, by, since }: { at: number; by: string; since: number }) {
  const me = useAppState().me;
  if (by === me || at <= since) return null;
  return <span className="pill new">New</span>;
}

export default function Shell({ children }: { children: ReactNode }) {
  const sheets = useSheets();
  const loc = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el?.closest?.('input, textarea, select, [contenteditable=true]');
      if ((e.key === '/' && !typing) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) { e.preventDefault(); openSearch(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="app">
      <Rail />
      <div className="main">
        <TopBar />
        <main className="page" key={loc.pathname} id="main">{children}</main>
        <p className="footer-line">The Sax Trap. Private portal.</p>
      </div>
      <TabBar />
      <UploadTray />
      <OfflineBar />
      {sheets.addBeat && <AddBeat initial={sheets.addBeat.files} />}
      {sheets.search && <Search />}
      {sheets.tour && <Tour />}
    </div>
  );
}
