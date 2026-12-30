import { Check, ChevronLeft, ChevronRight, Download, Pencil, Play, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { NAMES, slotLabel, TASK_STATUSES } from '../../shared/brand';
import type { Role, Task, TaskStatus } from '../../shared/types';
import { useSeen } from '../components/Shell';
import { Avatar, confirmDialog, Empty, Modal, PageHead, Seg, Tabs } from '../components/ui';
import { fmtSpan, turnaround, workLog, type Tally } from '../lib/derive';
import { act, dropFrom, patchList, useAppState, useIndex } from '../lib/store';
import { cls, csv, prettyDate, prettyWhen, saveBlob, startOfMonth, startOfWeek, uuid, ymd } from '../lib/util';

function TaskForm({ task, onClose }: { task?: Task; onClose: () => void }) {
  const st = useAppState();
  const [f, setF] = useState({ title: task?.title || '', notes: task?.notes || '', assignee: (task?.assignee || '') as Role | '', due_on: task?.due_on || '', beat_id: task?.beat_id || '' });
  const up = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const save = () => {
    const body = { title: f.title.trim(), notes: f.notes, assignee: f.assignee || null, due_on: f.due_on || null, beat_id: f.beat_id || null };
    onClose();
    if (task) act('task.update', { id: task.id, patch: body }, patchList('tasks', task.id, body)); else act('task.create', { id: uuid(), ...body });
  };
  return (
    <Modal title={task ? 'Edit task' : 'New task'} onClose={onClose} foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" onClick={save} disabled={!f.title.trim()} data-testid="task-save">{task ? 'Save' : 'Add task'}</button></>}>
      <label className="field"><span>Task</span><input className="input" value={f.title} onChange={(e) => up({ title: e.target.value })} placeholder="What needs doing" maxLength={200} data-testid="task-title" /></label>
      <div className="form-grid">
        <label className="field"><span>Who</span><select className="select" value={f.assignee} onChange={(e) => up({ assignee: e.target.value as Role | '' })}><option value="">Either of us</option><option value="fred">Fred</option><option value="azaiah">Azaiah</option></select></label>
        <label className="field"><span>Due</span><input type="date" className="input" value={f.due_on} onChange={(e) => up({ due_on: e.target.value })} /></label>
        <label className="field full"><span>Beat</span><select className="select" value={f.beat_id} onChange={(e) => up({ beat_id: e.target.value })}><option value="">None</option>{st.beats.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}</select></label>
        <label className="field full"><span>Note</span><textarea className="textarea" value={f.notes} onChange={(e) => up({ notes: e.target.value })} /></label>
      </div>
    </Modal>
  );
}

function TaskCard({ t }: { t: Task }) {
  const st = useAppState(); const idx = useIndex();
  const [edit, setEdit] = useState(false);
  const beat = t.beat_id ? idx.beats.get(t.beat_id) : null;
  const late = t.status !== 'done' && t.due_on && t.due_on < ymd(new Date());
  const set = (status: TaskStatus) => act('task.update', { id: t.id, patch: { status } }, patchList('tasks', t.id, { status }));
  const del = async () => { if (await confirmDialog({ title: 'Move this task to Trash?', body: t.title, yes: 'Move to Trash', danger: true })) act('trash.delete', { kind: 'task', id: t.id }, dropFrom('tasks', t.id)); };
  return (
    <div className="card task" data-testid="task" data-status={t.status}>
      <div className="row top">
        <div className="grow"><div className="task-title">{t.title}</div>{t.notes && <p className="small muted clamp2" style={{ marginTop: 3 }}>{t.notes}</p>}</div>
        {t.assignee ? <Avatar who={t.assignee} me={t.assignee === st.me} small /> : <span className="chip sm">Open</span>}
      </div>
      <div className="row wrap" style={{ gap: 8 }}>
        {t.auto_key && <span className="chip sm">Automatic</span>}
        {beat && <Link to={`/beats/${beat.id}`} className="chip sm">{beat.title}</Link>}
        {t.due_on && <span className={cls('data', late && 'hot')}>{late ? 'Late: ' : 'Due '}{prettyDate(t.due_on)}</span>}
        {t.status === 'done' && t.done_at && <span className="tiny muted">Done {prettyWhen(t.done_at)}</span>}
      </div>
      <div className="row">
        {t.status === 'todo' && <button className="btn small ghost grow" onClick={() => set('doing')}><Play />Start</button>}
        {t.status !== 'done' && <button className="btn small grow" onClick={() => set('done')} data-testid="task-done"><Check />Done</button>}
        {t.status === 'done' && <button className="btn small ghost grow" onClick={() => set('todo')}><RotateCcw />Reopen</button>}
        <button className="icon-btn small" onClick={() => setEdit(true)} aria-label={`Edit ${t.title}`}><Pencil /></button>
        <button className="icon-btn small" onClick={del} aria-label={`Delete ${t.title}`}><Trash2 /></button>
      </div>
      {edit && <TaskForm task={t} onClose={() => setEdit(false)} />}
    </div>
  );
}

function Tasks() {
  const st = useAppState();
  const [mine, setMine] = useState(true);
  const [add, setAdd] = useState(false);
  const [tab, setTab] = useState<'0' | '1' | '2'>('0');
  const list = st.tasks.filter((t) => !mine || t.assignee === st.me || t.assignee === null);
  const cols = TASK_STATUSES.map((s) => ({ ...s, list: list.filter((t) => t.status === s.id).sort((a, b) => (s.id === 'done' ? (b.done_at || 0) - (a.done_at || 0) : (a.due_on || '9').localeCompare(b.due_on || '9') || a.created_at - b.created_at)).slice(0, s.id === 'done' ? 30 : 500) }));
  return (
    <>
      <div className="filters">
        <button className={cls('chip', mine && 'on')} aria-pressed={mine} onClick={() => setMine(!mine)} data-testid="mine">Mine and open</button>
        <span className="grow" />
        <button className="btn small" onClick={() => setAdd(true)} data-testid="add-task"><Plus />New task</button>
      </div>
      {!st.tasks.length ? <Empty title="No tasks yet" action={<button className="btn" onClick={() => setAdd(true)}><Plus />New task</button>}>The pipeline adds tasks by itself when a beat needs visuals or a review. Add your own for anything else.</Empty> : (
        <>
          <div className="cols-tabs"><Tabs label="Task columns" value={tab} onChange={setTab} items={cols.map((c, i) => ({ id: String(i) as '0', label: c.label, count: c.list.length }))} /></div>
          <div className="cols" data-tab={tab}>
            {cols.map((c) => (
              <section className="col" key={c.id} aria-label={c.label} data-testid={`tasks-${c.id}`}>
                <div className="col-head"><h2>{c.label}</h2><span className="data"><b>{c.list.length}</b></span></div>
                {c.list.map((t) => <TaskCard key={t.id} t={t} />)}
                {!c.list.length && <p className="small muted" style={{ padding: '18px 4px' }}>Nothing here.</p>}
              </section>
            ))}
          </div>
        </>
      )}
      {add && <TaskForm onClose={() => setAdd(false)} />}
    </>
  );
}

function WorkLog() {
  const st = useAppState(); const idx = useIndex();
  const [span, setSpan] = useState<'week' | 'month'>('week');
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState<{ who: Role; what: keyof Tally } | null>(null);
  const [from, to] = useMemo(() => {
    if (span === 'week') { const a = startOfWeek(); a.setDate(a.getDate() + offset * 7); const b = new Date(a); b.setDate(a.getDate() + 7); return [a, b]; }
    const a = startOfMonth(); a.setMonth(a.getMonth() + offset); return [a, new Date(a.getFullYear(), a.getMonth() + 1, 1)];
  }, [span, offset]);
  const log = workLog(st, from.getTime(), to.getTime());
  const title = span === 'week' ? `${from.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} to ${new Date(to.getTime() - 1).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}` : from.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const COLS: { id: keyof Tally; label: string }[] = [{ id: 'uploaded', label: 'Beats uploaded' }, { id: 'visuals', label: 'Visuals delivered' }, { id: 'posted', label: 'Posts published' }];
  const lines = (who: Role, what: keyof Tally): { at: number; text: string; to: string }[] => {
    const t = log[who];
    if (what === 'uploaded') return t.uploaded.map((b) => ({ at: b.created_at, text: b.title, to: `/beats/${b.id}` }));
    if (what === 'visuals') return t.visuals.map((f) => ({ at: f.created_at, text: `${idx.beats.get(f.owner_id || '')?.title || 'Deleted beat'}: ${slotLabel(f.slot)} v${f.version}`, to: `/beats/${f.owner_id}` }));
    return t.posted.map((p) => ({ at: p.posted_at!, text: `${idx.beats.get(p.beat_id)?.title || 'Deleted beat'} on ${idx.platform(p.platform)?.label || p.platform}`, to: `/beats/${p.beat_id}` }));
  };
  const exportCsv = () => {
    const rows: (string | number)[][] = [['Person', 'What', 'When', 'Item']];
    for (const who of ['fred', 'azaiah'] as Role[]) for (const c of COLS) for (const l of lines(who, c.id)) rows.push([NAMES[who], c.label, new Date(l.at).toISOString(), l.text]);
    saveBlob(new Blob([csv(rows)], { type: 'text/csv' }), `sax-trap-work-log-${ymd(from)}.csv`);
  };
  return (
    <div className="stack">
      <div className="row wrap between">
        <Seg label="Range" value={span} onChange={(v) => { setSpan(v); setOffset(0); setOpen(null); }} items={[{ id: 'week', label: 'Week' }, { id: 'month', label: 'Month' }]} />
        <span className="row" style={{ gap: 4 }}>
          <button className="icon-btn small" onClick={() => { setOffset(offset - 1); setOpen(null); }} aria-label={`Previous ${span}`}><ChevronLeft /></button>
          <span className="data" style={{ minWidth: 150, justifyContent: 'center' }} data-testid="log-range"><b>{title}</b></span>
          <button className="icon-btn small" onClick={() => { setOffset(offset + 1); setOpen(null); }} disabled={offset >= 0} aria-label={`Next ${span}`}><ChevronRight /></button>
        </span>
        <button className="btn small ghost" onClick={exportCsv} data-testid="export-csv"><Download />Export CSV</button>
      </div>
      <div className="card pad" style={{ overflowX: 'auto' }}>
        <table className="stat-table" data-testid="work-log">
          <thead><tr><th scope="col">Who</th>{COLS.map((c) => <th scope="col" key={c.id}>{c.label}</th>)}</tr></thead>
          <tbody>
            {(['fred', 'azaiah'] as Role[]).map((who) => (
              <tr key={who}>
                <th scope="row"><span className="row"><Avatar who={who} me={who === st.me} small />{NAMES[who]}</span></th>
                {COLS.map((c) => <td key={c.id}><button className="n" onClick={() => setOpen(open?.who === who && open.what === c.id ? null : { who, what: c.id })} aria-expanded={open?.who === who && open.what === c.id} aria-label={`${NAMES[who]}, ${c.label}: ${log[who][c.id].length}. Show the list`} data-testid={`log-${who}-${c.id}`}>{log[who][c.id].length}</button></td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open && (
        <div className="card pad stack sm" data-testid="log-list">
          <span className="label">{NAMES[open.who]}: {COLS.find((c) => c.id === open.what)!.label.toLowerCase()}</span>
          {lines(open.who, open.what).map((l, i) => <Link key={i} to={l.to} className="row between" style={{ padding: '6px 0', borderTop: i ? '1px solid var(--line)' : 0 }}><span className="grow ellipsis">{l.text}</span><span className="tiny muted" style={{ whiteSpace: 'nowrap' }}>{prettyWhen(l.at)}</span></Link>)}
          {!lines(open.who, open.what).length && <p className="small muted">Nothing in this range.</p>}
        </div>
      )}
    </div>
  );
}

function Turnaround() {
  const st = useAppState();
  const t = turnaround(st);
  return (
    <div className="two">
      <div className="card pad stack"><span className="label">Upload to visuals ready</span><span className="display outline" style={{ fontSize: 44 }} data-testid="turn-visuals">{fmtSpan(t.toVisuals)}</span><p className="small muted">Average over {t.toVisualsN} beat{t.toVisualsN === 1 ? '' : 's'}: from the moment the beat was added to both visuals being in.</p></div>
      <div className="card pad stack"><span className="label">Approved to posted</span><span className="display outline" style={{ fontSize: 44 }} data-testid="turn-posted">{fmtSpan(t.toPosted)}</span><p className="small muted">Average over {t.toPostedN} beat{t.toPostedN === 1 ? '' : 's'}: from approval to the last platform being marked posted.</p></div>
    </div>
  );
}

export default function Tracker() {
  useSeen('tracker');
  const [sp, setSp] = useSearchParams();
  const tab = (['tasks', 'log', 'turnaround'].includes(sp.get('tab') || '') ? sp.get('tab') : 'tasks') as 'tasks' | 'log' | 'turnaround';
  return (
    <>
      <PageHead title="Tracker" sub="Who is doing what, what got done, and how fast a beat moves from upload to posted." />
      <Tabs label="Tracker views" value={tab} onChange={(v) => setSp(v === 'tasks' ? {} : { tab: v }, { replace: true })} items={[{ id: 'tasks', label: 'Tasks' }, { id: 'log', label: 'Work log' }, { id: 'turnaround', label: 'Turnaround' }]} />
      {tab === 'tasks' ? <Tasks /> : tab === 'log' ? <WorkLog /> : <Turnaround />}
    </>
  );
}
