import { ArrowDown, ArrowLeft, ArrowUp, ImagePlus, Pencil, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { RELEASE_KINDS, RELEASE_STATUSES } from '../../shared/brand';
import { BeatRow, SLOT_ACCEPT } from '../components/BeatBits';
import Comments from '../components/Comments';
import { confirmDialog, Cover, Empty, Neon, PickFiles, Pill, SectionTitle } from '../components/ui';
import { act, dropFrom, useAppState, useIndex } from '../lib/store';
import { enqueueUpload } from '../lib/upload';
import { prettyDate } from '../lib/util';
import { ReleaseForm } from './Releases';

export default function ReleasePage() {
  const { id = '' } = useParams();
  const st = useAppState(); const idx = useIndex(); const nav = useNavigate();
  const [edit, setEdit] = useState(false);
  const r = st.releases.find((x) => x.id === id);
  if (!r) return <Empty title="Release not found" action={<Link className="btn" to="/releases">Back to Releases</Link>}>It may have been moved to Trash.</Empty>;
  const beats = st.beats.filter((b) => b.release_id === r.id).sort((a, b) => a.release_sort - b.release_sort);
  const free = st.beats.filter((b) => !b.release_id);
  const setOrder = (ids: string[]) => act('release.beats', { id: r.id, beatIds: ids }, (s) => ({ ...s, beats: s.beats.map((b) => (ids.includes(b.id) ? { ...b, release_id: r.id, release_sort: ids.indexOf(b.id) } : b.release_id === r.id ? { ...b, release_id: null } : b)) }));
  const ids = beats.map((b) => b.id);
  const swap = (i: number, j: number) => { const n = [...ids]; [n[i], n[j]] = [n[j], n[i]]; setOrder(n); };
  const del = async () => { if (await confirmDialog({ title: 'Move this release to Trash?', body: `${r.title}. Its beats stay where they are.`, yes: 'Move to Trash', danger: true })) { nav('/releases'); act('trash.delete', { kind: 'release', id: r.id }, dropFrom('releases', r.id)); } };
  const posted = beats.filter((b) => b.status === 'posted').length;
  return (
    <div className="stack lg">
      <div>
        <Link to="/releases" className="btn small quiet" style={{ marginLeft: -10, marginBottom: 10 }}><ArrowLeft />Releases</Link>
        <div className="beat-hero">
          <Cover file={r.cover_file_id ? idx.files.get(r.cover_file_id) : null} size="lg" title={r.title} />
          <div className="grow stack sm">
            <div className="row wrap"><Pill large>{RELEASE_KINDS.find((k) => k.id === r.kind)?.label}</Pill><Pill large tone={r.status === 'released' ? 'posted' : r.status === 'in_progress' ? 'in_visuals' : undefined}>{RELEASE_STATUSES.find((k) => k.id === r.status)?.label}</Pill></div>
            <h1 className="display outline" data-testid="release-title-h">{r.title}</h1>
            <Neon />
            <div className="row wrap" style={{ gap: 14 }}><span className="data"><b>{beats.length}</b> beat{beats.length === 1 ? '' : 's'}</span><span className="data"><b>{posted}</b> posted</span>{r.release_date && <span className="data">Out <b>{prettyDate(r.release_date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</b></span>}</div>
          </div>
          <div className="row wrap">
            <PickFiles onFiles={(f) => enqueueUpload(f[0], { owner_type: 'release', owner_id: r.id, slot: 'cover' })} accept={SLOT_ACCEPT.cover}><ImagePlus />Cover</PickFiles>
            <button className="btn small ghost" onClick={() => setEdit(true)}><Pencil />Edit</button>
            <button className="icon-btn small" onClick={del} aria-label="Move this release to Trash"><Trash2 /></button>
          </div>
        </div>
      </div>
      {r.notes && <div className="note">{r.notes}</div>}
      <section>
        <SectionTitle title="Beats in order" />
        <div className="stack sm">
          {beats.map((b, i) => (
            <div className="row" key={b.id} data-testid="release-beat">
              <span className="data" style={{ width: 22, justifyContent: 'center' }}><b>{i + 1}</b></span>
              <div className="grow"><BeatRow beat={b} /></div>
              <button className="icon-btn small" onClick={() => swap(i, i - 1)} disabled={i === 0} aria-label={`Move ${b.title} up`}><ArrowUp /></button>
              <button className="icon-btn small" onClick={() => swap(i, i + 1)} disabled={i === beats.length - 1} aria-label={`Move ${b.title} down`}><ArrowDown /></button>
              <button className="icon-btn small" onClick={() => setOrder(ids.filter((x) => x !== b.id))} aria-label={`Take ${b.title} out of this release`}><X /></button>
            </div>
          ))}
          {!beats.length && <p className="muted small">No beats in this release yet.</p>}
        </div>
        {free.length > 0 && (
          <label className="field" style={{ marginTop: 14, maxWidth: 420 }}><span>Add a beat</span>
            <select className="select" value="" onChange={(e) => { if (e.target.value) setOrder([...ids, e.target.value]); }} data-testid="release-add-beat"><option value="">Pick a beat</option>{free.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}</select>
          </label>
        )}
      </section>
      <section><SectionTitle title="Comments" /><div className="card pad"><Comments type="release" id={r.id} /></div></section>
      {edit && <ReleaseForm release={r} onClose={() => setEdit(false)} />}
    </div>
  );
}
