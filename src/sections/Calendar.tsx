import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PageHead, Empty, Seg, Tabs, Pill } from '../components/ui';
import { act, patchList, useAppState, useIndex } from '../lib/store';
import { cls, parseYmd, ymd } from '../lib/util';

interface Item { key: string; day: string; at: number; title: string; sub: string; kind: 'scheduled' | 'posted' | 'release'; to: string; postId?: string }
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const time = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

export default function Calendar() {
  const st = useAppState(); const idx = useIndex(); const nav = useNavigate();
  const [tab, setTab] = useState<'upcoming' | 'history'>('upcoming');
  const [view, setView] = useState<'month' | 'agenda'>(() => (window.innerWidth < 640 ? 'agenda' : 'month'));
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [over, setOver] = useState('');
  const [sel, setSel] = useState('');
  const today = ymd(new Date());

  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    for (const p of st.posts) {
      const b = idx.beats.get(p.beat_id); if (!b) continue;
      const label = idx.platform(p.platform)?.label || p.platform;
      if (p.status === 'posted' && p.posted_at) out.push({ key: p.id, day: ymd(new Date(p.posted_at)), at: p.posted_at, title: b.title, sub: `${label}, posted ${time(p.posted_at)}`, kind: 'posted', to: `/post#${b.id}` });
      else if (p.status === 'scheduled' && p.scheduled_for) out.push({ key: p.id, day: ymd(new Date(p.scheduled_for)), at: p.scheduled_for, title: b.title, sub: `${label}, ${time(p.scheduled_for)}`, kind: 'scheduled', to: `/post#${b.id}`, postId: p.id });
    }
    for (const r of st.releases) if (r.release_date) out.push({ key: 'r' + r.id, day: r.release_date, at: parseYmd(r.release_date).getTime(), title: r.title, sub: 'Release date', kind: 'release', to: `/releases/${r.id}` });
    for (const b of st.beats) if (b.release_date && !b.release_id) out.push({ key: 'b' + b.id, day: b.release_date, at: parseYmd(b.release_date).getTime(), title: b.title, sub: 'Beat release date', kind: 'release', to: `/beats/${b.id}` });
    return out.sort((a, b) => a.at - b.at);
  }, [st.posts, st.releases, st.beats, idx]);

  const shown = items.filter((i) => (tab === 'history' ? i.kind === 'posted' || (i.kind === 'release' && i.day < today) : i.kind === 'scheduled' || (i.kind === 'release' && i.day >= today)));
  const byDay = useMemo(() => { const m = new Map<string, Item[]>(); for (const i of shown) { const l = m.get(i.day); if (l) l.push(i); else m.set(i.day, [i]); } return m; }, [shown]);

  const first = new Date(month); first.setDate(1 - ((first.getDay() + 6) % 7));
  const cells = Array.from({ length: 42 }, (_, i) => { const d = new Date(first); d.setDate(first.getDate() + i); return d; });
  const weeks = cells.slice(35).some((d) => d.getMonth() === month.getMonth()) ? 42 : 35;

  const reschedule = (postId: string, day: string) => {
    const p = st.posts.find((x) => x.id === postId); if (!p?.scheduled_for) return;
    const old = new Date(p.scheduled_for); const d = parseYmd(day); d.setHours(old.getHours(), old.getMinutes(), 0, 0);
    if (d.getTime() !== p.scheduled_for) act('post.update', { id: postId, patch: { scheduled_for: d.getTime() } }, patchList('posts', postId, { scheduled_for: d.getTime() }));
  };
  const agendaDays = [...byDay.keys()].sort((a, b) => (tab === 'history' ? b.localeCompare(a) : a.localeCompare(b)));
  const row = (i: Item) => (
    <Link key={i.key} to={i.to} className="card lift agenda-item" data-testid="agenda-item">
      <div className="grow"><div className="ellipsis" style={{ fontWeight: 600 }}>{i.title}</div><div className="tiny muted">{i.sub}</div></div>
      <Pill tone={i.kind === 'posted' ? 'posted' : i.kind === 'release' ? 'in_visuals' : 'scheduled'}>{i.kind}</Pill>
    </Link>
  );

  return (
    <>
      <PageHead title="Calendar" sub="Scheduled posts, what went out, and release dates. Times are shown in your own time zone.">
        <Seg label="View" value={view} onChange={setView} items={[{ id: 'month', label: 'Month' }, { id: 'agenda', label: 'Agenda' }]} />
      </PageHead>
      <Tabs label="Which items" value={tab} onChange={setTab} items={[{ id: 'upcoming', label: 'Upcoming', count: items.filter((i) => i.kind === 'scheduled').length }, { id: 'history', label: 'History', count: items.filter((i) => i.kind === 'posted').length }]} />
      {view === 'month' ? (
        <>
          <div className="row between" style={{ marginBottom: 12 }}>
            <h2 className="display" style={{ fontSize: 22 }} data-testid="cal-month">{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
            <span className="row" style={{ gap: 4 }}>
              <button className="icon-btn small" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="Previous month"><ChevronLeft /></button>
              <button className="btn small ghost" onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); }}>Today</button>
              <button className="icon-btn small" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="Next month"><ChevronRight /></button>
            </span>
          </div>
          <div className="cal-head" aria-hidden="true">{DAYS.map((d) => <span key={d}>{d}</span>)}</div>
          <div className="cal-grid" data-testid="cal-grid">
            {cells.slice(0, weeks).map((d) => {
              const key = ymd(d); const list = byDay.get(key) || [];
              return (
                <div
                  key={key} className={cls('cal-day', d.getMonth() !== month.getMonth() && 'out', key === today && 'today', over === key && 'over')} data-day={key}
                  onClick={() => setSel(sel === key ? '' : key)}
                  onDragOver={(e) => { if (e.dataTransfer.types.includes('text/post')) { e.preventDefault(); setOver(key); } }}
                  onDragLeave={() => setOver((o) => (o === key ? '' : o))}
                  onDrop={(e) => { e.preventDefault(); setOver(''); const id = e.dataTransfer.getData('text/post'); if (id) reschedule(id, key); }}
                >
                  <span className="d">{d.getDate()}</span>
                  <div className="items stack" style={{ gap: 3 }}>
                    {list.slice(0, 4).map((i) => (
                      <button key={i.key} className={cls('cal-item', i.kind === 'posted' && 'posted', i.kind === 'release' && 'release')} title={`${i.title}: ${i.sub}`} aria-label={`${i.title}: ${i.sub}`}
                        draggable={!!i.postId} onDragStart={(e) => { e.dataTransfer.setData('text/post', i.postId!); e.dataTransfer.effectAllowed = 'move'; }}
                        onClick={(e) => { if (window.innerWidth >= 640) { e.stopPropagation(); nav(i.to); } }} data-testid="cal-item">{i.title}</button>
                    ))}
                    {list.length > 4 && <span className="tiny muted">+{list.length - 4}</span>}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="tiny muted" style={{ marginTop: 10 }}>Drag a scheduled post to another day to move it. It keeps its time.</p>
          {sel && <section className="stack sm" style={{ marginTop: 16 }}><span className="label">{parseYmd(sel).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</span>{(byDay.get(sel) || []).map(row)}{!(byDay.get(sel) || []).length && <p className="small muted">Nothing on this day.</p>}</section>}
        </>
      ) : (
        <div className="stack lg">
          {agendaDays.map((d) => (
            <section className="agenda-day" key={d}>
              <span className={cls('label', d === today && 'hot')}>{d === today ? 'Today, ' : ''}{parseYmd(d).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</span>
              {byDay.get(d)!.map(row)}
            </section>
          ))}
          {!agendaDays.length && <Empty title={tab === 'upcoming' ? 'Nothing scheduled' : 'Nothing posted yet'} action={tab === 'upcoming' ? <Link className="btn ghost" to="/post">Open Ready to post</Link> : undefined}>{tab === 'upcoming' ? 'Give a post a date in Ready to post and it shows here.' : 'Posts marked as posted are listed here.'}</Empty>}
        </div>
      )}
    </>
  );
}
