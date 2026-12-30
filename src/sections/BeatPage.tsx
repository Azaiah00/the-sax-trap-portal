import { ArrowLeft, Check, Download, FileArchive, FileAudio, FileImage, FileVideo, File as FileIcon, Hand, History, Loader2, MessageSquareWarning, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { NAMES, SLOTS, STATUSES, isSingleSlot, slotLabel, statusLabel } from '../../shared/brand';
import { ORDER } from '../../shared/pipeline';
import type { Beat, FileRec, Slot } from '../../shared/types';
import { BeatEdit, BeatMeta, LinkForm, LinkRow, PostRow, SLOT_ACCEPT, uploadToBeat } from '../components/BeatBits';
import Comments from '../components/Comments';
import { VideoBox, WavePlayer, type PlayerHandle } from '../components/Media';
import { Avatar, confirmDialog, Cover, Empty, Neon, PickFiles, promptDialog, SectionTitle, Seg, StatusPill, Tags, useDrop } from '../components/ui';
import { activityFor } from '../lib/derive';
import { downloadFile, downloadZipOf, thumbOf } from '../lib/files';
import { act, dropFrom, patchBeat, useAppState, useIndex } from '../lib/store';
import { toast } from '../lib/toast';
import { useJobs } from '../lib/upload';
import { ago, cls, fmtBytes, fmtDur, uuid } from '../lib/util';

const KIND_ICON = { audio: FileAudio, video: FileVideo, image: FileImage, archive: FileArchive, doc: FileIcon, other: FileIcon };

function FileLine({ f, old }: { f: FileRec; old?: boolean }) {
  const Icon = KIND_ICON[f.kind]; const thumb = f.kind !== 'audio' ? thumbOf(f) : undefined;
  const del = async () => {
    if (old) {
      if (await confirmDialog({ title: 'Delete this old version for good?', body: `${f.name} (version ${f.version}) is removed from storage. This cannot be undone.`, yes: 'Delete for good', danger: true })) act('file.purgeVersion', { id: f.id }, dropFrom('files', f.id));
    } else if (await confirmDialog({ title: 'Move this file to Trash?', body: `${f.name}. It stays in Trash for 30 days.`, yes: 'Move to Trash', danger: true })) act('trash.delete', { kind: 'file', id: f.id }, dropFrom('files', f.id));
  };
  return (
    <div className="file-row" data-testid="file-row" data-slot={f.slot} data-version={f.version}>
      <span className="file-ico">{thumb ? <img src={thumb} alt="" loading="lazy" /> : <Icon aria-hidden="true" />}</span>
      <div className="grow">
        <div className="ellipsis" style={{ fontWeight: old ? 400 : 600 }}>{f.name}</div>
        <div className="row wrap" style={{ gap: 10, marginTop: 3 }}>
          {isSingleSlot(f.slot) && <span className="data">v{f.version}</span>}
          <span className="data">{fmtBytes(f.size_bytes)}</span>
          {f.duration_s ? <span className="data">{fmtDur(f.duration_s)}</span> : null}
          {f.width && f.height ? <span className="data">{f.width}x{f.height}</span> : null}
          <span className="tiny muted">{NAMES[f.uploaded_by]}, {ago(f.created_at)}</span>
        </div>
      </div>
      <button className="icon-btn small" onClick={() => downloadFile(f)} aria-label={`Download ${f.name}`} title="Download" data-testid="file-download"><Download /></button>
      <button className="icon-btn small" onClick={del} aria-label={`Delete ${f.name}`} title={old ? 'Delete for good' : 'Move to Trash'} data-testid="file-delete"><Trash2 /></button>
    </div>
  );
}

function SlotCard({ beat, slot, files }: { beat: Beat; slot: Slot; files: FileRec[] }) {
  const [older, setOlder] = useState(false);
  const def = SLOTS.find((s) => s.id === slot)!;
  const jobs = useJobs().filter((j) => j.owner_id === beat.id && j.slot === slot && j.status !== 'done' && j.status !== 'error');
  const cur = def.single ? files.filter((f) => f.is_current) : files;
  const old = def.single ? files.filter((f) => !f.is_current).sort((a, b) => b.version - a.version) : [];
  const drop = useDrop((fs) => uploadToBeat(beat, def.single ? fs.slice(0, 1) : fs, slot));
  return (
    <div className={cls('card', drop.over && 'dropping')} {...drop.props} data-testid={`slot-${slot}`}>
      <div className="slot-head">
        <div className="grow"><div style={{ fontWeight: 600 }}>{def.label}</div><div className="tiny muted">{def.hint}</div></div>
        {jobs.length > 0 && <Loader2 size={16} className="spin hot" aria-label="Uploading" />}
        <PickFiles onFiles={(fs) => uploadToBeat(beat, fs, slot)} multiple={!def.single} accept={SLOT_ACCEPT[slot]} testid={`pick-${slot}`}><Upload />{cur.length && def.single ? 'Replace' : 'Upload'}</PickFiles>
      </div>
      {cur.map((f) => <FileLine key={f.id} f={f} />)}
      {!cur.length && <p className="small muted" style={{ padding: '12px' }}>{jobs.length ? 'Uploading now.' : 'Nothing here yet. Drop a file on this box.'}</p>}
      {old.length > 0 && (
        <>
          <button className="btn small quiet block" onClick={() => setOlder(!older)} aria-expanded={older} data-testid="older"><History />{older ? 'Hide' : 'Show'} {old.length} older version{old.length === 1 ? '' : 's'}</button>
          {older && old.map((f) => <FileLine key={f.id} f={f} old />)}
        </>
      )}
    </div>
  );
}

function Visual({ beat, slot, ratio, files }: { beat: Beat; slot: 'visual_16x9' | 'visual_9x16'; ratio: '16 / 9' | '9 / 16'; files: FileRec[] }) {
  const versions = files.filter((f) => f.slot === slot).sort((a, b) => b.version - a.version);
  const [pick, setPick] = useState<string>('');
  const cur = versions.find((f) => f.id === pick) || versions.find((f) => f.is_current) || versions[0];
  const label = slot === 'visual_16x9' ? '16:9' : '9:16';
  const drop = useDrop((fs) => uploadToBeat(beat, fs.slice(0, 1), slot));
  return (
    <div className={cls('stack sm', drop.over && 'dropping', slot === 'visual_9x16' && 'tall')} {...drop.props} style={{ borderRadius: 12 }}>
      <VideoBox file={cur} ratio={ratio} tag={label} />
      <div className="row between">
        {versions.length > 1
          ? <label><span className="sr">Version of the {label} visual</span><select className="select sm" value={cur?.id} onChange={(e) => setPick(e.target.value)} data-testid={`version-${slot}`}>{versions.map((f) => <option key={f.id} value={f.id}>Version {f.version}{f.is_current ? ' (current)' : ''}</option>)}</select></label>
          : <span className="data">{cur ? `v${cur.version}, ${NAMES[cur.uploaded_by]}` : 'Not delivered'}</span>}
        <span className="row" style={{ gap: 4 }}>
          {cur && <button className="icon-btn small" onClick={() => downloadFile(cur)} aria-label={`Download the ${label} visual`} title="Download"><Download /></button>}
          <PickFiles onFiles={(fs) => uploadToBeat(beat, fs, slot)} accept={SLOT_ACCEPT[slot]} className="icon-btn small" label={`Upload a ${label} visual`} testid={`pick-${slot}`}><Upload /></PickFiles>
        </span>
      </div>
    </div>
  );
}

export default function BeatPage() {
  const { id = '' } = useParams();
  const st = useAppState(); const idx = useIndex(); const nav = useNavigate();
  const beat = idx.beats.get(id);
  const [edit, setEdit] = useState(false);
  const [addLink, setAddLink] = useState(false);
  const [which, setWhich] = useState<'beat_audio' | 'beat_tagged'>('beat_audio');
  const [zip, setZip] = useState('');
  const player = useRef<PlayerHandle>(null);
  const uploading = useJobs().some((j) => j.owner_id === id && j.slot === 'beat_audio' && j.status !== 'done' && j.status !== 'error');
  const files = useMemo(() => (idx.byBeat.get(id) || []).slice().sort((a, b) => b.created_at - a.created_at), [idx, id]);
  const drop = useDrop((fs) => beat && uploadToBeat(beat, fs));

  // space bar plays and pauses, unless you are typing
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.code !== 'Space' || el.closest('input, textarea, select, button, a, video, [role=slider], [role=dialog]')) return;
      e.preventDefault();
      document.querySelector<HTMLButtonElement>('[data-testid="beat-player"] [data-testid="play"]')?.click();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!beat) return <Empty title="Beat not found" action={<Link className="btn" to="/beats">Back to Beats</Link>}>It may have been moved to Trash.</Empty>;

  const cur = (slot: Slot) => files.find((f) => f.slot === slot && f.is_current);
  const audio = cur(which) || cur('beat_audio');
  const tagged = cur('beat_tagged');
  const v16 = cur('visual_16x9'), v9 = cur('visual_9x16');
  const posts = st.posts.filter((p) => p.beat_id === beat.id).sort((a, b) => st.platforms.findIndex((x) => x.id === a.platform) - st.platforms.findIndex((x) => x.id === b.platform));
  const links = st.links.filter((l) => l.scope === 'beat' && l.owner_id === beat.id);
  const history = activityFor(st.activity, beat.id).slice(0, 30);
  const missing = st.platforms.filter((p) => !posts.some((x) => x.platform === p.id));
  const stage = ORDER.indexOf(beat.status);
  const changes = beat.status === 'in_visuals' && !!beat.changes_requested_at;
  const canReview = !!(v16 && v9) && (beat.status === 'visuals_ready' || beat.status === 'in_visuals');

  const move = (s: Beat['status']) => { if (s !== beat.status) { act('beat.status', { id: beat.id, status: s }, patchBeat(beat.id, { status: s })); toast(`Moved to ${statusLabel(s)}`, 'success'); } };
  const approve = () => { act('beat.approve', { id: beat.id }, patchBeat(beat.id, { status: 'approved' })); toast('Approved. The posts are ready to schedule.', 'success'); };
  const askChanges = async () => {
    const note = await promptDialog({ title: 'Ask for changes', body: 'Say what should change. It goes back to the visuals queue with this note.', label: 'What should change', yes: 'Send back', multiline: true, placeholder: 'Slow the pan at the drop' });
    if (note?.trim()) act('beat.changes', { id: beat.id, note: note.trim() }, patchBeat(beat.id, { status: 'in_visuals', changes_requested_at: Date.now(), changes_note: note.trim() }));
  };
  const del = async () => {
    if (await confirmDialog({ title: 'Move this beat to Trash?', body: `${beat.title} and its files stay in Trash for 30 days, then are deleted for good.`, yes: 'Move to Trash', danger: true })) { nav('/beats'); act('trash.delete', { kind: 'beat', id: beat.id }, dropFrom('beats', beat.id)); }
  };
  const everything = async () => {
    const list = files.filter((f) => f.is_current || !isSingleSlot(f.slot));
    if (!list.length) return;
    setZip('Starting');
    try { await downloadZipOf(list, beat.title, (d, t) => setZip(`${d} of ${t}`)); } catch (e: any) { toast(e?.message || 'The download failed.', 'error'); }
    setZip('');
  };

  return (
    <div className={cls('stack lg', drop.over && 'dropping')} {...drop.props} style={{ borderRadius: 14 }} data-testid="beat-page">
      <div>
        <Link to="/beats" className="btn small quiet" style={{ marginLeft: -10, marginBottom: 10 }}><ArrowLeft />Beats</Link>
        <div className="beat-hero">
          <Cover file={beat.cover_file_id ? idx.files.get(beat.cover_file_id) : null} size="lg" title={beat.title} />
          <div className="grow stack sm">
            <div className="row wrap"><StatusPill beat={beat} large />{beat.claimed_by && (beat.status === 'uploaded' || beat.status === 'in_visuals') && <span className="row" style={{ gap: 6 }}><Avatar who={beat.claimed_by} me={beat.claimed_by === st.me} small /><span className="small muted">{beat.claimed_by === st.me ? 'You have it' : `${NAMES[beat.claimed_by]} has it`}</span></span>}</div>
            <h1 className="display outline" data-testid="beat-title">{beat.title}</h1>
            <Neon />
            <div className="row wrap" style={{ gap: 14 }}><BeatMeta beat={beat} /><Tags items={[...beat.moods, ...beat.genres]} /><span className="tiny muted">Added by {NAMES[beat.created_by]}, {ago(beat.created_at)}</span></div>
          </div>
          <div className="row wrap">
            {beat.status === 'uploaded' && <button className="btn" onClick={() => act('beat.claim', { id: beat.id }, patchBeat(beat.id, { status: 'in_visuals', claimed_by: st.me }))} data-testid="claim"><Hand />Claim for visuals</button>}
            {beat.status === 'in_visuals' && beat.claimed_by === st.me && !v16 && !v9 && <button className="btn small ghost" onClick={() => act('beat.unclaim', { id: beat.id }, patchBeat(beat.id, { status: 'uploaded', claimed_by: null }))}>Give it back</button>}
            <button className="btn small ghost" onClick={() => setEdit(true)} data-testid="beat-edit"><Pencil />Edit</button>
            <button className="btn small ghost" onClick={everything} disabled={!files.length || !!zip} data-testid="download-all"><Download />{zip ? `Zipping ${zip}` : 'Download everything'}</button>
            <button className="icon-btn small" onClick={del} aria-label="Move this beat to Trash" title="Move to Trash" data-testid="beat-delete"><Trash2 /></button>
          </div>
        </div>
        <div className="stepper" role="group" aria-label="Pipeline. Pick a step to move the beat there.">
          {STATUSES.map((s, i) => (
            <button key={s.id} className={cls('step', i < stage && 'done', i === stage && 'on')} aria-current={i === stage ? 'step' : undefined} onClick={() => move(s.id)} data-testid={`step-${s.id}`}><i aria-hidden="true" />{s.label}</button>
          ))}
        </div>
      </div>

      {changes && <div className="note amber" role="status" data-testid="changes-note"><span className="label" style={{ color: 'var(--amber)' }}>Changes requested</span><p style={{ marginTop: 6 }}>{beat.changes_note}</p></div>}

      <section className="card pad stack" data-testid="beat-player">
        <div className="row between">
          <span className="label">Listen</span>
          {tagged && cur('beat_audio') && <Seg label="Version to play" value={which} onChange={setWhich} items={[{ id: 'beat_audio', label: 'Clean' }, { id: 'beat_tagged', label: 'Tagged' }]} />}
        </div>
        {audio ? <WavePlayer key={audio.id} ref={player} file={audio} /> : <p className="muted">{uploading ? 'The audio is uploading. The player appears when it lands.' : 'No audio yet. Upload the beat below.'}</p>}
        {audio && <div className="row between"><span className="tiny muted ellipsis">{audio.name}</span><button className="btn small ghost" onClick={() => downloadFile(audio)} data-testid="download-beat"><Download />Download beat</button></div>}
      </section>

      {(beat.vibe || beat.notes) && (
        <section className="two">
          {beat.vibe && <div><span className="label">Vibe note for the visual</span><div className="note" style={{ marginTop: 8 }} data-testid="vibe">{beat.vibe}</div></div>}
          {beat.notes && <div><span className="label">Notes</span><div className="note" style={{ marginTop: 8, borderLeftColor: 'var(--line-2)', background: 'var(--ink-2)' }}>{beat.notes}</div></div>}
        </section>
      )}

      <section>
        <SectionTitle title="Visuals" />
        <div className="card pad stack">
          <div className="post-visuals">
            <Visual beat={beat} slot="visual_16x9" ratio="16 / 9" files={files} />
            <Visual beat={beat} slot="visual_9x16" ratio="9 / 16" files={files} />
          </div>
          <div className="row wrap between">
            <p className="small muted grow">{!v16 && !v9 ? 'Drop the 16:9 and 9:16 videos here. Each lands in the right slot by its own shape.' : !(v16 && v9) ? `Still missing the ${v16 ? '9:16' : '16:9'} visual.` : beat.status === 'visuals_ready' ? 'Both visuals are in. Either of you can approve.' : stage >= 3 ? `Approved${beat.approved_at ? ' ' + ago(beat.approved_at) : ''}.` : 'Both visuals are in.'}</p>
            {canReview && (
              <span className="row wrap">
                <button className="btn ghost" onClick={askChanges} data-testid="ask-changes"><MessageSquareWarning />Ask for changes</button>
                <button className="btn" onClick={approve} data-testid="approve"><Check />Approve</button>
              </span>
            )}
          </div>
        </div>
      </section>

      {(posts.length > 0 || stage >= 3) && (
        <section>
          <SectionTitle title="Posts"><Link to={`/post#${beat.id}`}>Caption and schedule</Link></SectionTitle>
          <div className="card pad" style={{ paddingTop: 4, paddingBottom: 4 }}>
            {posts.map((p) => <PostRow key={p.id} post={p} beat={beat} />)}
            {!posts.length && <p className="muted small" style={{ padding: '12px 0' }}>No posts yet.</p>}
          </div>
          {missing.length > 0 && <div className="row wrap" style={{ marginTop: 10 }}><span className="tiny muted">Add a platform:</span>{missing.map((p) => <button key={p.id} className="chip sm" onClick={() => act('post.create', { id: uuid(), beat_id: beat.id, platform: p.id })}><Plus />{p.label}</button>)}</div>}
        </section>
      )}

      <section>
        <SectionTitle title="Files" />
        <div className="grid" style={{ ['--min' as any]: '330px' }}>
          {SLOTS.filter((s) => s.id !== 'visual_16x9' && s.id !== 'visual_9x16').map((s) => <SlotCard key={s.id} beat={beat} slot={s.id} files={files.filter((f) => f.slot === s.id)} />)}
        </div>
      </section>

      <div className="split">
        <section>
          <SectionTitle title="Comments" />
          <div className="card pad"><Comments type="beat" id={beat.id} getTime={() => player.current?.time() ?? 0} onSeek={(s) => { player.current?.seek(s); document.querySelector('[data-testid="beat-player"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }} /></div>
        </section>
        <div className="stack lg">
          <section>
            <SectionTitle title="Links"><button className="link" onClick={() => setAddLink(true)} data-testid="beat-add-link">Add a link</button></SectionTitle>
            <div className="card">{links.map((l) => <LinkRow key={l.id} link={l} />)}{!links.length && <p className="small muted" style={{ padding: 14 }}>Store page and streaming links for this beat go here.</p>}</div>
          </section>
          <section>
            <SectionTitle title="History" />
            <div className="card pad" data-testid="history">
              {history.map((a) => <div className="act" key={a.id}><Avatar who={a.by} me={a.by === st.me} small /><p className="grow small"><b>{NAMES[a.by]}</b> {a.text}</p><span className="tiny muted" style={{ whiteSpace: 'nowrap' }}>{ago(a.at)}</span></div>)}
              {!history.length && <p className="small muted">Nothing yet.</p>}
            </div>
          </section>
        </div>
      </div>
      {edit && <BeatEdit beat={beat} onClose={() => setEdit(false)} />}
      {addLink && <LinkForm scope="beat" ownerId={beat.id} onClose={() => setAddLink(false)} />}
    </div>
  );
}
