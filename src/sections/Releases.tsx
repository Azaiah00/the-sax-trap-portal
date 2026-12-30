import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { RELEASE_KINDS, RELEASE_STATUSES } from '../../shared/brand';
import type { Release, ReleaseKind, ReleaseStatus } from '../../shared/types';
import { NewBadge, useSeen } from '../components/Shell';
import { Cover, Empty, Modal, PageHead, Pill } from '../components/ui';
import { act, patchList, useAppState, useIndex } from '../lib/store';
import { prettyDate, uuid } from '../lib/util';

export function ReleaseForm({ release, onClose }: { release?: Release; onClose: () => void }) {
  const nav = useNavigate();
  const [f, setF] = useState({ title: release?.title || '', kind: (release?.kind || 'volume') as ReleaseKind, status: (release?.status || 'planning') as ReleaseStatus, release_date: release?.release_date || '', notes: release?.notes || '' });
  const up = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const save = async () => {
    onClose();
    if (release) act('release.update', { id: release.id, patch: { ...f, title: f.title.trim(), release_date: f.release_date || null } }, patchList('releases', release.id, { ...f, release_date: f.release_date || null }));
    else { const id = uuid(); if (await act('release.create', { id, title: f.title.trim(), kind: f.kind, release_date: f.release_date || null, notes: f.notes })) nav(`/releases/${id}`); }
  };
  return (
    <Modal title={release ? 'Edit release' : 'New release'} onClose={onClose} foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" onClick={save} disabled={!f.title.trim()} data-testid="release-save">{release ? 'Save' : 'Create'}</button></>}>
      <label className="field"><span>Title</span><input className="input" value={f.title} onChange={(e) => up({ title: e.target.value })} placeholder="The Sax Trap Vol. 2" maxLength={160} data-testid="release-title" /></label>
      <div className="form-grid">
        <label className="field"><span>Kind</span><select className="select" value={f.kind} onChange={(e) => up({ kind: e.target.value as ReleaseKind })}>{RELEASE_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select></label>
        <label className="field"><span>Date</span><input type="date" className="input" value={f.release_date} onChange={(e) => up({ release_date: e.target.value })} /></label>
        {release && <label className="field full"><span>Status</span><select className="select" value={f.status} onChange={(e) => up({ status: e.target.value as ReleaseStatus })}>{RELEASE_STATUSES.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select></label>}
        <label className="field full"><span>Notes</span><textarea className="textarea" value={f.notes} onChange={(e) => up({ notes: e.target.value })} /></label>
      </div>
    </Modal>
  );
}

export default function Releases() {
  const st = useAppState(); const idx = useIndex();
  const since = useSeen('releases');
  const [add, setAdd] = useState(false);
  const list = [...st.releases].sort((a, b) => (b.release_date || '9').localeCompare(a.release_date || '9') || b.created_at - a.created_at);
  return (
    <>
      <PageHead title="Releases" sub="Volumes, tapes, packs and singles, with the beats in each and how many are posted."><button className="btn" onClick={() => setAdd(true)} data-testid="add-release"><Plus />New release</button></PageHead>
      {!list.length && <Empty title="No releases yet" action={<button className="btn" onClick={() => setAdd(true)}><Plus />New release</button>}>Group beats into a volume or a tape and track it to release day.</Empty>}
      <div className="grid" style={{ ['--min' as any]: '230px' }}>
        {list.map((r) => {
          const beats = st.beats.filter((b) => b.release_id === r.id);
          return (
            <Link key={r.id} to={`/releases/${r.id}`} className="card lift beat-card" data-testid="release-card">
              <Cover file={r.cover_file_id ? idx.files.get(r.cover_file_id) : null} size="fill" title={r.title} />
              <div className="row"><span className="beat-title ellipsis grow">{r.title}</span><NewBadge at={r.created_at} by={r.created_by} since={since} /></div>
              <div className="row wrap" style={{ gap: 8 }}><Pill>{RELEASE_KINDS.find((k) => k.id === r.kind)?.label}</Pill><Pill tone={r.status === 'released' ? 'posted' : r.status === 'in_progress' ? 'in_visuals' : undefined}>{RELEASE_STATUSES.find((k) => k.id === r.status)?.label}</Pill></div>
              <div className="row wrap" style={{ gap: 12 }}><span className="data"><b>{beats.length}</b> beat{beats.length === 1 ? '' : 's'}</span><span className="data"><b>{beats.filter((b) => b.status === 'posted').length}</b> posted</span>{r.release_date && <span className="data">{prettyDate(r.release_date, { month: 'short', day: 'numeric', year: 'numeric' })}</span>}</div>
            </Link>
          );
        })}
      </div>
      {add && <ReleaseForm onClose={() => setAdd(false)} />}
    </>
  );
}
