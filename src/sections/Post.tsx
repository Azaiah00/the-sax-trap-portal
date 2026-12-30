import { CalendarClock } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CAPTION_LIMITS } from '../../shared/brand';
import type { Beat } from '../../shared/types';
import { BeatMeta, CaptionCount, PostRow } from '../components/BeatBits';
import { VideoBox } from '../components/Media';
import { useSeen } from '../components/Shell';
import { CopyBtn, Empty, PageHead, StatusPill } from '../components/ui';
import { captionFor } from '../lib/derive';
import { act, patchBeat, useAppState, useIndex } from '../lib/store';
import { cls, fromLocalInput } from '../lib/util';

function CaptionEditor({ beat, platforms }: { beat: Beat; platforms: string[] }) {
  const [caption, setCaption] = useState(beat.caption);
  const [hashtags, setHashtags] = useState(beat.hashtags);
  useEffect(() => { setCaption(beat.caption); setHashtags(beat.hashtags); }, [beat.id]); // eslint-disable-line
  const save = () => { if (caption !== beat.caption || hashtags !== beat.hashtags) act('beat.update', { id: beat.id, patch: { caption, hashtags } }, patchBeat(beat.id, { caption, hashtags })); };
  const text = [caption.trim(), hashtags.trim()].filter(Boolean).join('\n\n');
  const keywordDm = /\b(dm|comment|message)\s+(me|us)?\s*(the\s+word\s+)?["'“]?[A-Z]{3,}["'”]?\b/.test(caption) && !/message us/i.test(caption);
  return (
    <div className="stack">
      <label className="field"><span>Base caption</span>
        <textarea className="textarea" style={{ minHeight: 110 }} value={caption} onChange={(e) => setCaption(e.target.value)} onBlur={save} placeholder="What goes under the video on every platform" data-testid="caption" />
        <small>Calls to action say "message us". No keyword-DM prompts.{keywordDm ? ' This one reads like a keyword prompt.' : ''}</small>
      </label>
      <label className="field"><span>Hashtags</span><input className="input" value={hashtags} onChange={(e) => setHashtags(e.target.value)} onBlur={save} placeholder="#thesaxtrap #typebeat" data-testid="hashtags" /></label>
      <div className="row wrap between">
        <span className="row wrap" style={{ gap: 12 }}>{platforms.filter((p) => CAPTION_LIMITS[p]).map((p) => <span key={p} className="row" style={{ gap: 5 }}><span className="tiny muted">{p.replace('_', ' ')}</span><CaptionCount text={text} platform={p} /></span>)}</span>
        <CopyBtn text={text} label="Copy caption" what="Caption" />
      </div>
    </div>
  );
}

function PostBlock({ beat, platform, open }: { beat: Beat; platform: string; open: boolean }) {
  const st = useAppState(); const idx = useIndex();
  const [all, setAll] = useState('');
  let posts = st.posts.filter((p) => p.beat_id === beat.id).sort((a, b) => st.platforms.findIndex((x) => x.id === a.platform) - st.platforms.findIndex((x) => x.id === b.platform));
  const unscheduled = posts.filter((p) => p.status === 'planned' || p.status === 'ready');
  if (platform) posts = posts.filter((p) => p.platform === platform);
  if (open) posts = posts.filter((p) => p.status !== 'posted' && p.status !== 'skipped');
  const applyAll = async () => { const t = fromLocalInput(all); if (!t) return; setAll(''); for (const p of unscheduled) await act('post.update', { id: p.id, patch: { scheduled_for: t } }); };
  const done = st.posts.filter((p) => p.beat_id === beat.id && p.status === 'posted').length;
  const live = st.posts.filter((p) => p.beat_id === beat.id && p.status !== 'skipped').length;
  return (
    <article className="card post-block" id={beat.id} data-testid="post-block" data-beat={beat.id}>
      <header className="row wrap between">
        <div className="grow">
          <Link to={`/beats/${beat.id}`} className="display" style={{ fontSize: 26, overflowWrap: 'anywhere' }}>{beat.title}</Link>
          <div className="row wrap" style={{ gap: 12, marginTop: 6 }}><StatusPill beat={beat} /><BeatMeta beat={beat} /><span className="data"><b>{done}</b> of {live} posted</span></div>
        </div>
      </header>
      <div className="split">
        <div className="post-visuals">
          <VideoBox file={idx.cur(beat.id, 'visual_16x9')} ratio="16 / 9" tag="16:9" />
          <VideoBox file={idx.cur(beat.id, 'visual_9x16')} ratio="9 / 16" tag="9:16" />
        </div>
        <CaptionEditor beat={beat} platforms={st.platforms.map((p) => p.id)} />
      </div>
      <div>
        {unscheduled.length > 1 && (
          <div className="row wrap" style={{ paddingBottom: 12 }}>
            <label className="row" style={{ gap: 8 }}><span className="label">One date for all {unscheduled.length}</span><input type="datetime-local" className="input sm" style={{ width: 'auto' }} value={all} onChange={(e) => setAll(e.target.value)} data-testid="all-when" /></label>
            <button className="btn small ghost" onClick={applyAll} disabled={!all} data-testid="all-apply"><CalendarClock />Set</button>
          </div>
        )}
        {posts.map((p) => <PostRow key={p.id} post={p} beat={beat} />)}
        {!posts.length && <p className="muted small" style={{ padding: '12px 0', borderTop: '1px solid var(--line)' }}>{open || platform ? 'Nothing left here with these filters.' : 'No posts yet. Add platforms on the beat page.'}</p>}
      </div>
    </article>
  );
}

export default function PostPage() {
  const st = useAppState();
  useSeen('post');
  const loc = useLocation();
  const [platform, setPlatform] = useState('');
  const [open, setOpen] = useState(false);
  const [showPosted, setShowPosted] = useState(false);
  const beats = useMemo(() => st.beats.filter((b) => b.status === 'approved' || b.status === 'scheduled' || (showPosted && b.status === 'posted')).sort((a, b) => (b.approved_at || b.updated_at) - (a.approved_at || a.updated_at)), [st.beats, showPosted]);
  useEffect(() => { const el = loc.hash && document.getElementById(loc.hash.slice(1)); if (el) el.scrollIntoView({ block: 'start' }); }, [loc.hash, beats.length]);
  const postedCount = st.beats.filter((b) => b.status === 'posted').length;
  return (
    <>
      <PageHead title="Ready to post" sub="Approved beats with the right file and caption for every platform. Posting is done by hand on each platform. Mark it here so nothing is forgotten." />
      <div className="filters">
        <label><span className="sr">Platform</span><select className="select sm" value={platform} onChange={(e) => setPlatform(e.target.value)} data-testid="filter-platform"><option value="">Every platform</option>{st.platforms.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
        <button className={cls('chip', open && 'on')} aria-pressed={open} onClick={() => setOpen(!open)} data-testid="filter-open">Not posted yet</button>
        {postedCount > 0 && <button className={cls('chip', showPosted && 'on')} aria-pressed={showPosted} onClick={() => setShowPosted(!showPosted)}>Show finished ({postedCount})</button>}
      </div>
      <div className="stack lg">
        {beats.map((b) => <PostBlock key={b.id} beat={b} platform={platform} open={open} />)}
        {!beats.length && <Empty title="Nothing to post yet" action={<Link className="btn ghost" to="/queue">Open the visuals queue</Link>}>A beat lands here when both visuals are approved.</Empty>}
      </div>
    </>
  );
}
