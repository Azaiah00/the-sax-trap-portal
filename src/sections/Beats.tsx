import { LayoutGrid, List, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ACCEPT, STATUSES } from '../../shared/brand';
import { isStatus, kindOf } from '../../shared/pipeline';
import type { Beat } from '../../shared/types';
import { BeatMeta, BeatRow } from '../components/BeatBits';
import { useSeen } from '../components/Shell';
import { Avatar, Cover, Empty, PageHead, Seg, StatusPill, Tags, useDrop } from '../components/ui';
import { openAddBeat } from '../lib/sheets';
import { useAppState, useIndex } from '../lib/store';
import { ago, cls } from '../lib/util';

type Sort = 'newest' | 'title' | 'bpm';

export default function Beats() {
  const st = useAppState(); const idx = useIndex();
  const since = useSeen('beats');
  const [sp, setSp] = useSearchParams();
  const status = sp.get('status') || '';
  const [release, setRelease] = useState('');
  const [mood, setMood] = useState('');
  const [genre, setGenre] = useState('');
  const [mine, setMine] = useState(false);
  const [sort, setSort] = useState<Sort>('newest');
  const [view, setView] = useState<'list' | 'grid'>(() => (localStorage.getItem('stp.beatsView') as 'list' | 'grid') || 'list');
  const drop = useDrop((files) => openAddBeat(files.filter((f) => kindOf(f.name, f.type) === 'audio')));

  const moods = useMemo(() => [...new Set(st.beats.flatMap((b) => b.moods))].sort(), [st.beats]);
  const genres = useMemo(() => [...new Set(st.beats.flatMap((b) => b.genres))].sort(), [st.beats]);
  const list = useMemo(() => {
    let l = st.beats.filter((b) => (!status || b.status === status) && (!release || b.release_id === release) && (!mood || b.moods.includes(mood)) && (!genre || b.genres.includes(genre)) && (!mine || b.claimed_by === st.me || b.created_by === st.me));
    const by: Record<Sort, (a: Beat, b: Beat) => number> = { newest: (a, b) => b.created_at - a.created_at, title: (a, b) => a.title.localeCompare(b.title), bpm: (a, b) => (b.bpm || 0) - (a.bpm || 0) };
    return [...l].sort(by[sort]);
  }, [st.beats, st.me, status, release, mood, genre, mine, sort]);
  const setStatus = (v: string) => { const n = new URLSearchParams(sp); if (v) n.set('status', v); else n.delete('status'); setSp(n, { replace: true }); };
  const filtered = !!(status || release || mood || genre || mine);

  return (
    <div {...drop.props} className={cls(drop.over && 'dropping')} style={{ borderRadius: 14, border: '1.5px dashed transparent', margin: -8, padding: 8 }}>
      <PageHead title="Beats" sub="Every beat, from uploaded to posted everywhere. Drop audio anywhere on this page to add beats.">
        <button className="btn" onClick={() => openAddBeat()} data-testid="beats-add"><Plus />Add beat</button>
      </PageHead>
      <div className="filters">
        <label><span className="sr">Status</span><select className="select sm" value={isStatus(status) ? status : ''} onChange={(e) => setStatus(e.target.value)} data-testid="filter-status"><option value="">Any status</option>{STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        {st.releases.length > 0 && <label><span className="sr">Release</span><select className="select sm" value={release} onChange={(e) => setRelease(e.target.value)}><option value="">Any release</option>{st.releases.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}</select></label>}
        {moods.length > 0 && <label><span className="sr">Mood</span><select className="select sm" value={mood} onChange={(e) => setMood(e.target.value)}><option value="">Any mood</option>{moods.map((m) => <option key={m}>{m}</option>)}</select></label>}
        {genres.length > 0 && <label><span className="sr">Genre</span><select className="select sm" value={genre} onChange={(e) => setGenre(e.target.value)}><option value="">Any genre</option>{genres.map((m) => <option key={m}>{m}</option>)}</select></label>}
        <button className={cls('chip', mine && 'on')} aria-pressed={mine} onClick={() => setMine(!mine)}>Mine</button>
        <span className="grow" />
        <label><span className="sr">Sort</span><select className="select sm" value={sort} onChange={(e) => setSort(e.target.value as Sort)}><option value="newest">Newest</option><option value="title">Title</option><option value="bpm">BPM</option></select></label>
        <Seg label="View" value={view} onChange={(v) => { setView(v); localStorage.setItem('stp.beatsView', v); }} items={[{ id: 'list', label: <List aria-label="List" />, title: 'List' }, { id: 'grid', label: <LayoutGrid aria-label="Grid" />, title: 'Grid' }]} />
      </div>
      {!list.length && (filtered
        ? <Empty title="No beats match">Change the filters to see more.</Empty>
        : <Empty title="No beats yet" action={<button className="btn" onClick={() => openAddBeat()}><Plus />Add the first beat</button>}>Pick the audio file. Accepted: {ACCEPT.audio.join(', ')}.</Empty>)}
      {view === 'list'
        ? <div className="stack sm" data-testid="beat-list">{list.map((b) => <BeatRow key={b.id} beat={b} since={since} />)}</div>
        : (
          <div className="grid" style={{ ['--min' as any]: '200px' }} data-testid="beat-grid">
            {list.map((b) => (
              <Link key={b.id} to={`/beats/${b.id}`} className="card lift beat-card" data-testid="beat-row">
                <Cover file={b.cover_file_id ? idx.files.get(b.cover_file_id) : null} size="fill" title={b.title} />
                <div className="row between"><span className="beat-title ellipsis">{b.title}</span>{b.claimed_by && <Avatar who={b.claimed_by} me={b.claimed_by === st.me} small />}</div>
                <div className="row wrap" style={{ gap: 10 }}><BeatMeta beat={b} /><span className="tiny muted">{ago(b.created_at)}</span></div>
                <Tags items={b.moods.slice(0, 3)} />
                <div><StatusPill beat={b} /></div>
              </Link>
            ))}
          </div>
        )}
    </div>
  );
}
