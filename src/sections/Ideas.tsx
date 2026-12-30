import { MessageSquare, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { IDEA_STATUSES, NAMES } from '../../shared/brand';
import type { Idea, IdeaStatus } from '../../shared/types';
import Comments from '../components/Comments';
import { NewBadge, useSeen } from '../components/Shell';
import { Avatar, confirmDialog, Empty, Modal, PageHead, TagInput, Tags } from '../components/ui';
import { act, dropFrom, patchList, useAppState, useIndex } from '../lib/store';
import { ago, cls, uuid } from '../lib/util';

function IdeaForm({ idea, onClose }: { idea?: Idea; onClose: () => void }) {
  const st = useAppState();
  const [f, setF] = useState({ title: idea?.title || '', body: idea?.body || '', tags: idea?.tags || [], beat_id: idea?.beat_id || '' });
  const up = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const save = () => {
    const body = { title: f.title.trim(), body: f.body, tags: f.tags, beat_id: f.beat_id || null };
    onClose();
    if (idea) act('idea.update', { id: idea.id, patch: body }, patchList('ideas', idea.id, body)); else act('idea.create', { id: uuid(), ...body });
  };
  return (
    <Modal title={idea ? 'Edit idea' : 'New idea'} onClose={onClose} foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" onClick={save} disabled={!f.title.trim()} data-testid="idea-save">{idea ? 'Save' : 'Add idea'}</button></>}>
      <label className="field"><span>Idea</span><input className="input" value={f.title} onChange={(e) => up({ title: e.target.value })} placeholder="One line" maxLength={200} data-testid="idea-title" /></label>
      <label className="field"><span>More</span><textarea className="textarea" style={{ minHeight: 120 }} value={f.body} onChange={(e) => up({ body: e.target.value })} placeholder="What, why, a link to a reference" data-testid="idea-body" /></label>
      <div className="form-grid">
        <label className="field"><span>Tags</span><TagInput value={f.tags} onChange={(tags) => up({ tags })} placeholder="visual, series, collab" /></label>
        <label className="field"><span>Beat</span><select className="select" value={f.beat_id} onChange={(e) => up({ beat_id: e.target.value })}><option value="">None</option>{st.beats.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}</select></label>
      </div>
    </Modal>
  );
}

function IdeaCard({ idea, since, startOpen }: { idea: Idea; since: number; startOpen: boolean }) {
  const st = useAppState(); const idx = useIndex();
  const [open, setOpen] = useState(startOpen);
  const [edit, setEdit] = useState(false);
  const n = st.comments.filter((c) => c.target_type === 'idea' && c.target_id === idea.id).length;
  const beat = idea.beat_id ? idx.beats.get(idea.beat_id) : null;
  const del = async () => { if (await confirmDialog({ title: 'Move this idea to Trash?', body: idea.title, yes: 'Move to Trash', danger: true })) act('trash.delete', { kind: 'idea', id: idea.id }, dropFrom('ideas', idea.id)); };
  return (
    <article className={cls('card pad stack', startOpen && 'active')} id={idea.id} data-testid="idea">
      <div className="row top">
        <Avatar who={idea.created_by} me={idea.created_by === st.me} small />
        <div className="grow">
          <div className="row"><h2 className="task-title grow" style={{ fontSize: 16 }}>{idea.title}</h2><NewBadge at={idea.created_at} by={idea.created_by} since={since} /></div>
          <span className="tiny muted">{NAMES[idea.created_by]}, {ago(idea.created_at)}</span>
        </div>
        <label><span className="sr">Status of {idea.title}</span><select className="select sm" value={idea.status} onChange={(e) => act('idea.update', { id: idea.id, patch: { status: e.target.value } }, patchList('ideas', idea.id, { status: e.target.value as IdeaStatus }))} data-testid="idea-status">{IDEA_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
      </div>
      {idea.body && <p className="wrap-any" style={{ whiteSpace: 'pre-wrap' }}>{idea.body}</p>}
      <div className="row wrap"><Tags items={idea.tags} />{beat && <Link to={`/beats/${beat.id}`} className="chip sm">{beat.title}</Link>}</div>
      <div className="row">
        <button className="btn small ghost" onClick={() => setOpen(!open)} aria-expanded={open} data-testid="idea-comments"><MessageSquare />{n ? `${n} comment${n === 1 ? '' : 's'}` : 'Comment'}</button>
        <span className="grow" />
        <button className="icon-btn small" onClick={() => setEdit(true)} aria-label={`Edit ${idea.title}`}><Pencil /></button>
        <button className="icon-btn small" onClick={del} aria-label={`Delete ${idea.title}`}><Trash2 /></button>
      </div>
      {open && <Comments type="idea" id={idea.id} />}
      {edit && <IdeaForm idea={idea} onClose={() => setEdit(false)} />}
    </article>
  );
}

export default function Ideas() {
  const st = useAppState();
  const since = useSeen('ideas');
  const loc = useLocation();
  const [add, setAdd] = useState(false);
  const [status, setStatus] = useState('');
  const focus = loc.hash.slice(1);
  useEffect(() => { if (focus) document.getElementById(focus)?.scrollIntoView({ block: 'center' }); }, [focus]);
  const list = st.ideas.filter((i) => !status || i.status === status).sort((a, b) => b.created_at - a.created_at);
  return (
    <>
      <PageHead title="Ideas" sub="Quick notes from either of you. Talk them through in the comments, then mark what is planned."><button className="btn" onClick={() => setAdd(true)} data-testid="add-idea"><Plus />New idea</button></PageHead>
      {st.ideas.length > 0 && (
        <div className="filters">
          <button className={cls('chip', !status && 'on')} aria-pressed={!status} onClick={() => setStatus('')}>All</button>
          {IDEA_STATUSES.map((s) => <button key={s.id} className={cls('chip', status === s.id && 'on')} aria-pressed={status === s.id} onClick={() => setStatus(s.id)}>{s.label}</button>)}
        </div>
      )}
      {!st.ideas.length && <Empty title="No ideas yet" action={<button className="btn" onClick={() => setAdd(true)}><Plus />New idea</button>}>A visual series, a collab, a hook for a caption. Drop it here before it is gone.</Empty>}
      <div className="grid" style={{ ['--min' as any]: '360px' }}>{list.map((i) => <IdeaCard key={i.id} idea={i} since={since} startOpen={i.id === focus} />)}</div>
      {st.ideas.length > 0 && !list.length && <p className="muted">No ideas with this status.</p>}
      {add && <IdeaForm onClose={() => setAdd(false)} />}
    </>
  );
}
