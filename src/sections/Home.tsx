import { ArrowRight, Download, Plus } from 'lucide-react';
import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { NAMES, STATUSES } from '../../shared/brand';
import type { Beat, FileRec, Role } from '../../shared/types';
import { useSeen } from '../components/Shell';
import { Avatar, CopyBtn, Cover, Empty, Neon, Pill, SectionTitle } from '../components/ui';
import { captionFor, needs, stillToPost, waitingLine, workLog, type Need } from '../lib/derive';
import { downloadFile, thumbOf } from '../lib/files';
import { openAddBeat } from '../lib/sheets';
import { act, patchBeat, useAppState, useIndex } from '../lib/store';
import { ago, prettyWhen, startOfWeek } from '../lib/util';

function NeedCard({ n }: { n: Need }) {
  const st = useAppState(); const idx = useIndex(); const nav = useNavigate();
  const b = n.beat;
  const whose = n.who === st.me ? 'Yours' : n.who ? NAMES[n.who] : 'Open';
  return (
    <div className="card lift hoverable q-card" data-testid="need" data-kind={n.kind}>
      <Link to={n.to} className="row top">
        <Cover file={b.cover_file_id ? idx.files.get(b.cover_file_id) : null} title={b.title} />
        <div className="grow">
          <span className="label hot">{n.label}</span>
          <div className="beat-title ellipsis" style={{ marginTop: 5 }}>{b.title}</div>
          <p className="small muted clamp2" style={{ marginTop: 3 }}>{n.detail}</p>
        </div>
      </Link>
      <div className="row between">
        <span className="row" style={{ gap: 6 }}>{n.who ? <Avatar who={n.who} me={n.who === st.me} small /> : null}<Pill tone={n.who === st.me ? 'in_visuals' : undefined}>{whose}</Pill></span>
        {n.kind === 'visuals'
          ? <button className="btn small" onClick={() => act('beat.claim', { id: b.id }, patchBeat(b.id, { status: 'in_visuals', claimed_by: st.me }))} data-testid="claim">Claim</button>
          : <button className="btn small ghost" onClick={() => nav(n.to)}>{n.kind === 'review' ? 'Review' : n.kind === 'dates' || n.kind === 'due' ? 'Open post' : 'Open'}<ArrowRight /></button>}
      </div>
    </div>
  );
}

function PostCard({ beat, file, tall }: { beat: Beat; file: FileRec; tall?: boolean }) {
  const st = useAppState(); const idx = useIndex();
  const left = stillToPost(st, beat.id).filter((p) => idx.platform(p.platform)?.aspect === (tall ? '9:16' : '16:9'));
  const url = thumbOf(file);
  return (
    <div className="card post-card" data-testid="shelf-card">
      <Link to={`/post#${beat.id}`} className="thumb" style={{ ['--ar' as any]: tall ? '9 / 16' : '16 / 9' }} aria-label={`${beat.title}, open in Ready to post`}>
        {url ? <img src={url} alt="" loading="lazy" /> : <span className="ph" />}
        <span className="tag">{tall ? '9:16' : '16:9'}</span>
      </Link>
      <div className="beat-title ellipsis">{beat.title}</div>
      <p className="tiny muted clamp2" style={{ minHeight: 34 }}>{left.length ? `To post: ${left.map((p) => idx.platform(p.platform)?.label || p.platform).join(', ')}` : 'Posted everywhere in this format.'}</p>
      <div className="row">
        <button className="btn small ghost grow" onClick={() => downloadFile(file)} aria-label={`Download the ${tall ? '9:16' : '16:9'} visual for ${beat.title}`}><Download />{tall ? 'File' : 'Download'}</button>
        <CopyBtn text={captionFor(beat, left[0])} what="Caption" label="Copy the caption" icon />
      </div>
    </div>
  );
}

export default function Home() {
  const st = useAppState(); const idx = useIndex();
  useSeen('home');
  const list = useMemo(() => needs(st), [st]);
  const hour = new Date().getHours();
  const greet = hour < 5 ? 'Still up' : hour < 12 ? 'Morning' : hour < 18 ? 'Afternoon' : 'Evening';
  const ready = st.beats.filter((b) => b.status === 'approved' || b.status === 'scheduled').sort((a, b) => (b.approved_at || 0) - (a.approved_at || 0));
  const wide = ready.map((b) => ({ b, f: idx.cur(b.id, 'visual_16x9') })).filter((x) => x.f);
  const tall = ready.map((b) => ({ b, f: idx.cur(b.id, 'visual_9x16') })).filter((x) => x.f);
  const week = workLog(st, startOfWeek().getTime(), Date.now() + 1);
  const coming = st.posts.filter((p) => p.status === 'scheduled' && p.scheduled_for).sort((a, b) => a.scheduled_for! - b.scheduled_for!).slice(0, 5);
  const waiting = list.filter((n) => n.kind !== 'making');
  const making = list.filter((n) => n.kind === 'making');

  if (!st.beats.length) return (
    <>
      <section className="hero"><h1 className="display outline">{greet}, {NAMES[st.me]}</h1><Neon /><p className="waiting">The room is empty. Add the first beat and the rest of the portal comes alive.</p></section>
      <Empty title="No beats yet" action={<button className="btn" onClick={() => openAddBeat()}><Plus />Add the first beat</button>}>Pick the audio file. The portal tracks it from upload to posted everywhere.</Empty>
    </>
  );

  return (
    <div className="stack lg">
      <section className="hero">
        <h1 className="display outline" data-testid="greeting">{greet}, {NAMES[st.me]}</h1>
        <Neon />
        <p className="waiting" data-testid="waiting-line">{waitingLine(list, st.me)}</p>
      </section>

      <section>
        <SectionTitle title="Needs you"><Link to="/queue">Visuals queue</Link></SectionTitle>
        {waiting.length ? <div className="grid" style={{ ['--min' as any]: '290px' }}>{waiting.slice(0, 9).map((n) => <NeedCard key={n.key} n={n} />)}</div> : <Empty slim title="All clear">Nothing is waiting on either of you.</Empty>}
        {making.length > 0 && <p className="small muted" style={{ marginTop: 12 }}>In progress: {making.map((n, i) => <span key={n.key}>{i ? ', ' : ''}<Link to={n.to} style={{ color: 'var(--bone)' }}>{n.beat.title}</Link> ({n.who ? NAMES[n.who] : 'unclaimed'})</span>)}</p>}
      </section>

      <section>
        <SectionTitle title="Ready to post"><Link to="/post">Open all</Link></SectionTitle>
        {wide.length + tall.length === 0 ? <Empty slim title="Nothing approved yet">Approved beats show here with their files and captions one tap away.</Empty> : (
          <div className="stack">
            {wide.length > 0 && <><span className="label">16:9 for YouTube and X</span><div className="shelf wide">{wide.map(({ b, f }) => <PostCard key={b.id} beat={b} file={f!} />)}</div></>}
            {tall.length > 0 && <><span className="label">9:16 for Shorts, Reels and TikTok</span><div className="shelf tall">{tall.map(({ b, f }) => <PostCard key={b.id} beat={b} file={f!} tall />)}</div></>}
          </div>
        )}
      </section>

      <section>
        <SectionTitle title="Pipeline" />
        <div className="counters">
          {STATUSES.map((s) => {
            const n = st.beats.filter((b) => b.status === s.id).length;
            return (
              <Link key={s.id} to={`/beats?status=${s.id}`} className={`card lift counter ${n ? 'has' : ''}`} data-testid={`count-${s.id}`}>
                <span className="n">{n}</span><span className="label">{s.label}</span>
              </Link>
            );
          })}
        </div>
      </section>

      <div className="split">
        <section>
          <SectionTitle title="This week"><Link to="/tracker?tab=log">Work log</Link></SectionTitle>
          <div className="card pad">
            <table className="stat-table">
              <thead><tr><th scope="col">Since Monday</th><th scope="col">Beats uploaded</th><th scope="col">Visuals delivered</th><th scope="col">Posts published</th></tr></thead>
              <tbody>{(['fred', 'azaiah'] as Role[]).map((r) => (
                <tr key={r}><th scope="row"><span className="row"><Avatar who={r} me={r === st.me} small />{NAMES[r]}</span></th><td className="n">{week[r].uploaded.length}</td><td className="n">{week[r].visuals.length}</td><td className="n">{week[r].posted.length}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </section>
        <section>
          <SectionTitle title="Coming up"><Link to="/calendar">Calendar</Link></SectionTitle>
          <div className="card pad stack sm">
            {coming.map((p) => { const b = idx.beats.get(p.beat_id); return b ? (
              <Link key={p.id} to={`/post#${b.id}`} className="row between" style={{ padding: '6px 0' }}>
                <span className="grow"><span className="ellipsis" style={{ display: 'block', fontWeight: 600 }}>{b.title}</span><span className="tiny muted">{idx.platform(p.platform)?.label || p.platform}</span></span>
                <span className="data">{prettyWhen(p.scheduled_for)}</span>
              </Link>) : null; })}
            {!coming.length && <p className="muted small">Nothing scheduled. Set dates in Ready to post.</p>}
          </div>
        </section>
      </div>

      <section>
        <SectionTitle title="Latest"><Link to="/activity">All activity</Link></SectionTitle>
        <div className="card pad">
          {st.activity.slice(0, 10).map((a) => (
            <div className="act" key={a.id}><Avatar who={a.by} me={a.by === st.me} small /><p className="grow"><b>{NAMES[a.by]}</b> {a.text}</p><span className="tiny muted" style={{ whiteSpace: 'nowrap' }}>{ago(a.at)}</span></div>
          ))}
        </div>
      </section>
    </div>
  );
}
