/** Pieces shared by the beat screens: metadata rows, the edit sheet, smart uploads, post rows, link rows. */
import { Check, Download, ExternalLink, Mail, Pencil, RotateCcw, SkipForward, Trash2, Type } from 'lucide-react';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { ACCEPT, CAPTION_LIMITS, KEYS, LINK_CATEGORIES, LINK_PLATFORMS, NAMES } from '../../shared/brand';
import { cleanHandle, isSafeHref, normalizeUrl } from '../../shared/links';
import { kindOf, slotForVideo } from '../../shared/pipeline';
import type { Beat, FileRec, Link, LinkCategory, Post, Slot } from '../../shared/types';
import { captionFor } from '../lib/derive';
import { downloadFile } from '../lib/files';
import { videoSize } from '../lib/media';
import { act, dropFrom, patchBeat, patchList, useAppState, useIndex } from '../lib/store';
import { toast } from '../lib/toast';
import { enqueueUpload } from '../lib/upload';
import { ago, cls, fromLocalInput, prettyWhen, toLocalInput, uuid } from '../lib/util';
import { Avatar, chooseDialog, confirmDialog, CopyBtn, Cover, Modal, Pill, promptDialog, StatusPill, TagInput, Tags } from './ui';

export const SLOT_ACCEPT: Partial<Record<Slot, string>> = {
  beat_audio: ACCEPT.audio.map((e) => '.' + e).join(','), beat_tagged: ACCEPT.audio.map((e) => '.' + e).join(','), stems: '.zip',
  cover: ACCEPT.image.map((e) => '.' + e).join(','), thumbnail: ACCEPT.image.map((e) => '.' + e).join(','),
  visual_16x9: ACCEPT.video.map((e) => '.' + e).join(','), visual_9x16: ACCEPT.video.map((e) => '.' + e).join(','), clip: ACCEPT.video.map((e) => '.' + e).join(','),
};

/** Upload files to a beat. Videos go to the 16:9 or 9:16 slot by their own dimensions; the app asks only when it cannot tell. */
export async function uploadToBeat(beat: Pick<Beat, 'id' | 'title'>, files: File[], slot?: Slot) {
  for (const file of files) {
    const kind = kindOf(file.name, file.type);
    if (kind === 'other' || kind === 'doc') { toast(`${file.name}: that file type is not accepted.`, 'error'); continue; }
    let to: Slot | null = slot || null;
    if (!to && kind === 'video') {
      const size = await videoSize(file);
      to = slotForVideo(size?.width, size?.height);
      if (!to) to = await chooseDialog({
        title: 'Where does this video go?', body: `${file.name} is ${size ? `${size.width} x ${size.height}` : 'a size the browser could not read'}, which is neither 16:9 nor 9:16.`,
        options: [{ id: 'visual_16x9', label: 'Visual 16:9' }, { id: 'visual_9x16', label: 'Visual 9:16' }, { id: 'clip', label: 'Extra clip' }],
      }) as Slot | null;
    } else if (!to && kind === 'archive') to = 'stems';
    else if (!to && kind === 'image') to = await chooseDialog({ title: 'What is this image?', body: file.name, options: [{ id: 'reference', label: 'Reference for the visual' }, { id: 'cover', label: 'Cover art' }, { id: 'thumbnail', label: 'Video thumbnail' }] }) as Slot | null;
    else if (!to && kind === 'audio') to = await chooseDialog({ title: 'What is this audio?', body: file.name, options: [{ id: 'beat_audio', label: 'New version of the beat' }, { id: 'beat_tagged', label: 'Tagged version' }, { id: 'other', label: 'Something else' }] }) as Slot | null;
    if (!to) continue;
    enqueueUpload(file, { owner_type: 'beat', owner_id: beat.id, slot: to });
  }
}

export function BeatMeta({ beat }: { beat: Beat }) {
  return (
    <>
      {beat.bpm ? <span className="data"><b>{beat.bpm}</b> BPM</span> : null}
      {beat.musical_key ? <span className="data"><b>{beat.musical_key}</b></span> : null}
    </>
  );
}

export function BeatRow({ beat, since = Infinity, extra }: { beat: Beat; since?: number; extra?: React.ReactNode }) {
  const st = useAppState(); const idx = useIndex();
  return (
    <RouterLink to={`/beats/${beat.id}`} className="card lift beat-row" data-testid="beat-row">
      <Cover file={beat.cover_file_id ? idx.files.get(beat.cover_file_id) : null} title={beat.title} />
      <div className="grow">
        <div className="row"><span className="beat-title ellipsis">{beat.title}</span>{beat.created_by !== st.me && beat.created_at > since && <span className="pill new">New</span>}</div>
        <div className="meta"><BeatMeta beat={beat} /><Tags items={beat.moods.slice(0, 3)} /><span className="tiny muted">{ago(beat.created_at)}</span></div>
      </div>
      {extra}
      {beat.claimed_by && (beat.status === 'uploaded' || beat.status === 'in_visuals') && <Avatar who={beat.claimed_by} me={beat.claimed_by === st.me} small />}
      <StatusPill beat={beat} />
    </RouterLink>
  );
}

export function BeatEdit({ beat, onClose }: { beat: Beat; onClose: () => void }) {
  const st = useAppState();
  const [f, setF] = useState({ title: beat.title, bpm: beat.bpm ? String(beat.bpm) : '', musical_key: beat.musical_key || '', genres: beat.genres, moods: beat.moods, vibe: beat.vibe, notes: beat.notes, release_date: beat.release_date || '', release_id: beat.release_id || '' });
  const up = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const save = async () => {
    if (!f.title.trim()) return;
    const patch = { title: f.title.trim(), bpm: f.bpm ? Number(f.bpm) : null, musical_key: f.musical_key || null, genres: f.genres, moods: f.moods, vibe: f.vibe, notes: f.notes, release_date: f.release_date || null };
    onClose();
    await act('beat.update', { id: beat.id, patch }, patchBeat(beat.id, patch as Partial<Beat>));
    if ((f.release_id || null) !== beat.release_id) {
      if (beat.release_id) await act('release.beats', { id: beat.release_id, beatIds: st.beats.filter((b) => b.release_id === beat.release_id && b.id !== beat.id).sort((a, b) => a.release_sort - b.release_sort).map((b) => b.id) });
      if (f.release_id) await act('release.beats', { id: f.release_id, beatIds: [...st.beats.filter((b) => b.release_id === f.release_id).sort((a, b) => a.release_sort - b.release_sort).map((b) => b.id), beat.id] });
    }
  };
  return (
    <Modal title="Edit beat" onClose={onClose} foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" onClick={save} disabled={!f.title.trim()} data-testid="beat-save">Save</button></>}>
      <BeatFields f={f} up={up} releases={st.releases} />
      <label className="field"><span>Notes</span><textarea className="textarea" value={f.notes} onChange={(e) => up({ notes: e.target.value })} placeholder="Anything else worth keeping with this beat" /></label>
      <label className="field"><span>Release date</span><input type="date" className="input" value={f.release_date} onChange={(e) => up({ release_date: e.target.value })} /></label>
    </Modal>
  );
}

export interface BeatForm { title: string; bpm: string; musical_key: string; genres: string[]; moods: string[]; vibe: string; release_id: string }
export function BeatFields<T extends BeatForm>({ f, up, releases, bpmNote }: { f: T; up: (p: Partial<BeatForm>) => void; releases: { id: string; title: string }[]; bpmNote?: string }) {
  return (
    <div className="form-grid">
      <label className="field full"><span>Title</span><input className="input" value={f.title} onChange={(e) => up({ title: e.target.value })} maxLength={160} data-testid="f-title" /></label>
      <label className="field"><span>BPM</span><input className="input mono" inputMode="numeric" value={f.bpm} onChange={(e) => up({ bpm: e.target.value.replace(/[^\d.]/g, '').slice(0, 6) })} placeholder="140" data-testid="f-bpm" />{bpmNote && <small data-testid="bpm-note">{bpmNote}</small>}</label>
      <label className="field"><span>Key</span><select className="select" value={f.musical_key} onChange={(e) => up({ musical_key: e.target.value })} data-testid="f-key"><option value="">Not set</option>{KEYS.map((k) => <option key={k}>{k}</option>)}</select></label>
      <label className="field"><span>Moods</span><TagInput value={f.moods} onChange={(moods) => up({ moods })} placeholder="dark, smooth, late night" /></label>
      <label className="field"><span>Genres</span><TagInput value={f.genres} onChange={(genres) => up({ genres })} placeholder="trap, r&b" /></label>
      <label className="field full"><span>Vibe note for the visual</span><textarea className="textarea" value={f.vibe} onChange={(e) => up({ vibe: e.target.value })} placeholder="What should the visual feel like?" data-testid="f-vibe" /></label>
      {releases.length > 0 && <label className="field full"><span>Release</span><select className="select" value={f.release_id} onChange={(e) => up({ release_id: e.target.value })}><option value="">None</option>{releases.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}</select></label>}
    </div>
  );
}

// ---------- posts ----------
export function CaptionCount({ text, platform }: { text: string; platform: string }) {
  const limit = CAPTION_LIMITS[platform];
  if (!limit) return <span className="data">{text.length}</span>;
  return <span className={cls('data', text.length > limit ? 'count-over' : 'count-ok')} data-testid={`count-${platform}`}>{text.length} / {limit}</span>;
}

function CaptionOverride({ post, beat, label, onClose }: { post: Post; beat: Beat; label: string; onClose: () => void }) {
  const [caption, setCaption] = useState(post.caption);
  const [hashtags, setHashtags] = useState(post.hashtags);
  const preview = captionFor(beat, { ...post, caption, hashtags });
  const save = () => { onClose(); act('post.update', { id: post.id, patch: { caption, hashtags } }, patchList('posts', post.id, { caption, hashtags })); };
  return (
    <Modal title={`${label} caption`} onClose={onClose} foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" onClick={save} data-testid="override-save">Save</button></>}>
      <p className="muted small">Leave a box empty to use the beat's base caption or hashtags on {label}.</p>
      <label className="field"><span>Caption for {label}</span><textarea className="textarea" style={{ minHeight: 130 }} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder={beat.caption || 'Base caption is empty'} data-testid="override-caption" /></label>
      <label className="field"><span>Hashtags for {label}</span><input className="input" value={hashtags} onChange={(e) => setHashtags(e.target.value)} placeholder={beat.hashtags || '#thesaxtrap'} /></label>
      <div className="row between"><span className="label">What will be copied</span><CaptionCount text={preview} platform={post.platform} /></div>
      <div className="note">{preview || 'Nothing yet.'}</div>
    </Modal>
  );
}

export function PostRow({ post, beat }: { post: Post; beat: Beat }) {
  const idx = useIndex();
  const [edit, setEdit] = useState(false);
  const p = idx.platform(post.platform);
  const label = p?.label || post.platform;
  const file: FileRec | undefined = post.file_id ? idx.files.get(post.file_id) : undefined;
  const text = captionFor(beat, post);
  const limit = CAPTION_LIMITS[post.platform];
  const posted = post.status === 'posted', skipped = post.status === 'skipped';

  const markPosted = async () => {
    const url = await promptDialog({ title: `Posted on ${label}`, body: 'Paste the link to the live post.', label: 'Link to the post', yes: 'Mark posted', placeholder: 'https://' });
    if (url === null) return;
    const u = normalizeUrl(url);
    if (!u.ok || u.url.startsWith('mailto:')) { toast(u.ok ? 'Paste the link to the live post.' : u.error, 'error'); return; }
    act('post.posted', { id: post.id, url: u.url }, patchList('posts', post.id, { status: 'posted', posted_url: u.url, posted_at: Date.now() }));
  };
  const setWhen = (v: string) => { const t = fromLocalInput(v); act('post.update', { id: post.id, patch: { scheduled_for: t } }, patchList('posts', post.id, { scheduled_for: t, status: t ? 'scheduled' : 'planned' })); };

  return (
    <div className="plat-row" data-testid="post-row" data-platform={post.platform} data-status={post.status}>
      <div className="row">
        <div className="grow">
          <div className="row"><span style={{ fontWeight: 600 }}>{label}</span><span className="data">{p?.aspect}</span></div>
          <div className="row wrap" style={{ marginTop: 6, gap: 6 }}>
            <Pill tone={posted ? 'posted' : skipped ? 'skipped' : post.status === 'scheduled' ? 'scheduled' : undefined}>{post.status}</Pill>
            {post.caption || post.hashtags ? <span className="chip sm">Own caption</span> : null}
            {limit && text.length > limit ? <span className="chip sm hot">Over {limit}</span> : null}
          </div>
        </div>
      </div>
      <div className="stack sm">
        {posted ? (
          <span className="small muted">Posted {prettyWhen(post.posted_at)}{post.posted_by ? ` by ${NAMES[post.posted_by]}` : ''}</span>
        ) : (
          <label className="field"><span className="sr">Date and time for {label}</span>
            <input type="datetime-local" className="input sm" value={toLocalInput(post.scheduled_for)} onChange={(e) => setWhen(e.target.value)} disabled={skipped} aria-label={`Date and time for ${label}`} data-testid="post-when" />
          </label>
        )}
        {!file && !skipped && <span className="tiny hot">No {p?.aspect} visual yet</span>}
      </div>
      <div className="acts">
        <CopyBtn text={text} label="Caption" what={`${label} caption`} />
        {file && <button className="btn small ghost" onClick={() => downloadFile(file)}><Download />File</button>}
        <button className="icon-btn small" onClick={() => setEdit(true)} aria-label={`Edit the ${label} caption`} title="Caption for this platform"><Type /></button>
        {posted ? (
          <>
            {isSafeHref(post.posted_url) && <a className="btn small ghost" href={post.posted_url} target="_blank" rel="noopener noreferrer"><ExternalLink />Open</a>}
            <button className="icon-btn small" onClick={() => act('post.unpost', { id: post.id }, patchList('posts', post.id, { status: 'planned', posted_url: null, posted_at: null }))} aria-label={`Mark ${label} as not posted`} title="Not posted after all"><RotateCcw /></button>
          </>
        ) : skipped ? (
          <button className="btn small ghost" onClick={() => act('post.update', { id: post.id, patch: { status: 'planned' } }, patchList('posts', post.id, { status: 'planned' }))}>Bring back</button>
        ) : (
          <>
            <button className="btn small" onClick={markPosted} data-testid="mark-posted"><Check />Mark posted</button>
            <button className="icon-btn small" onClick={() => act('post.update', { id: post.id, patch: { status: 'skipped' } }, patchList('posts', post.id, { status: 'skipped' }))} aria-label={`Skip ${label} for this beat`} title="Skip this platform"><SkipForward /></button>
          </>
        )}
      </div>
      {edit && <CaptionOverride post={post} beat={beat} label={label} onClose={() => setEdit(false)} />}
    </div>
  );
}

// ---------- links ----------
export function LinkMark({ link }: { link: Pick<Link, 'platform' | 'label' | 'url'> }) {
  if (link.url.startsWith('mailto:')) return <span className="link-mark" aria-hidden="true"><Mail /></span>;
  const s = (link.platform || link.label || '?').replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean);
  const t = s.length > 1 ? s[0][0] + s[1][0] : (s[0] || '?').slice(0, 2);
  return <span className="link-mark" aria-hidden="true">{t.toUpperCase()}</span>;
}

export function LinkForm({ link, scope = 'label', ownerId, onClose }: { link?: Link; scope?: Link['scope']; ownerId?: string; onClose: () => void }) {
  const [f, setF] = useState({ platform: link?.platform || '', category: (link?.category || 'social') as LinkCategory, label: link?.label || '', url: link?.url.replace(/^mailto:/, '') || '', handle: link?.handle || '', notes: link?.notes || '' });
  const [err, setErr] = useState('');
  const up = (p: Partial<typeof f>) => { setF((x) => ({ ...x, ...p })); setErr(''); };
  const pick = (name: string) => { const hit = LINK_PLATFORMS.find((x) => x.name.toLowerCase() === name.trim().toLowerCase()); up(hit ? { platform: hit.name, category: hit.category } : { platform: name }); };
  const save = async () => {
    const u = normalizeUrl(f.url);
    if (!u.ok) { setErr(u.error); return; }
    const body = { category: f.category, platform: f.platform.trim(), label: f.label.trim(), url: u.url, handle: cleanHandle(f.handle), notes: f.notes };
    onClose();
    if (link) await act('link.update', { id: link.id, patch: body }, patchList('links', link.id, body));
    else await act('link.create', { id: uuid(), scope, owner_id: ownerId, ...body });
  };
  return (
    <Modal title={link ? 'Edit link' : 'Add a link'} onClose={onClose} foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" onClick={save} disabled={!f.url.trim()} data-testid="link-save">{link ? 'Save' : 'Add link'}</button></>}>
      <div className="form-grid">
        <label className="field"><span>Platform</span>
          <input className="input" list="platform-list" value={f.platform} onChange={(e) => pick(e.target.value)} placeholder="Pick one or type your own" data-testid="link-platform" />
          <datalist id="platform-list">{LINK_PLATFORMS.map((p) => <option key={p.name} value={p.name} />)}</datalist>
        </label>
        <label className="field"><span>Category</span><select className="select" value={f.category} onChange={(e) => up({ category: e.target.value as LinkCategory })} data-testid="link-category">{LINK_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
        <label className="field full"><span>Link</span><input className="input" value={f.url} onChange={(e) => up({ url: e.target.value })} placeholder="instagram.com/thesaxtrap" inputMode="url" autoCapitalize="none" spellCheck={false} aria-invalid={!!err} data-testid="link-url" />{err ? <small className="hot" role="alert" data-testid="link-error">{err}</small> : <small>https:// is added for you.</small>}</label>
        <label className="field"><span>Label</span><input className="input" value={f.label} onChange={(e) => up({ label: e.target.value })} placeholder="Main Instagram" data-testid="link-label" /></label>
        <label className="field"><span>Handle</span><input className="input" value={f.handle} onChange={(e) => up({ handle: e.target.value })} placeholder="@thesaxtrap" autoCapitalize="none" data-testid="link-handle" /></label>
        <label className="field full"><span>Note</span><textarea className="textarea" value={f.notes} onChange={(e) => up({ notes: e.target.value })} placeholder="Who runs it, what it is for" /><small>Never put a password here. Notes are for reminders only.</small></label>
      </div>
    </Modal>
  );
}

export function LinkRow({ link, grip }: { link: Link; grip?: React.ReactNode }) {
  const [edit, setEdit] = useState(false);
  const title = link.label || link.platform || link.url.replace(/^https?:\/\/|^mailto:/, '');
  const shown = link.url.replace(/^https?:\/\/(www\.)?|^mailto:/, '').replace(/\/$/, '');
  const del = async () => { if (await confirmDialog({ title: 'Move this link to Trash?', body: title, yes: 'Move to Trash', danger: true })) act('trash.delete', { kind: 'link', id: link.id }, dropFrom('links', link.id)); };
  return (
    <div className="link-row" data-testid="link-row">
      {grip}
      <LinkMark link={link} />
      <div className="grow">
        <div className="row"><span className="ellipsis" style={{ fontWeight: 600 }}>{title}</span>{link.platform && link.label ? <span className="chip sm">{link.platform}</span> : null}</div>
        <div className="row" style={{ gap: 8 }}><span className="tiny muted mono ellipsis">{shown}</span>{link.handle && <span className="tiny hot mono">{link.handle}</span>}</div>
        {link.notes && <p className="tiny muted clamp2" style={{ marginTop: 3 }}>{link.notes}</p>}
      </div>
      <div className="link-acts">
        <CopyBtn text={link.url.replace(/^mailto:/, '')} what="Link" label="Copy the link" icon />
        {link.handle && <CopyBtn text={link.handle} label="Handle" what="Handle" />}
        {isSafeHref(link.url) && <a className="icon-btn small" href={link.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${title}`} title="Open"><ExternalLink /></a>}
        <button className="icon-btn small" onClick={() => setEdit(true)} aria-label={`Edit ${title}`} title="Edit" data-testid="link-edit"><Pencil /></button>
        <button className="icon-btn small" onClick={del} aria-label={`Delete ${title}`} title="Delete" data-testid="link-delete"><Trash2 /></button>
      </div>
      {edit && <LinkForm link={link} onClose={() => setEdit(false)} />}
    </div>
  );
}
