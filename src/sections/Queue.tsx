import { Download, Hand, Upload } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { NAMES } from '../../shared/brand';
import type { Beat } from '../../shared/types';
import { BeatMeta, uploadToBeat } from '../components/BeatBits';
import { WavePlayer } from '../components/Media';
import { useSeen } from '../components/Shell';
import { Avatar, Cover, Empty, PageHead, PickFiles, Tabs, Tags, useDrop } from '../components/ui';
import { queueBuckets } from '../lib/derive';
import { downloadFile } from '../lib/files';
import { openAddBeat } from '../lib/sheets';
import { act, patchBeat, useAppState, useIndex } from '../lib/store';
import { useJobs } from '../lib/upload';
import { ago, cls } from '../lib/util';

function QueueCard({ beat }: { beat: Beat }) {
  const st = useAppState(); const idx = useIndex();
  const audio = idx.cur(beat.id, 'beat_audio');
  const v16 = idx.cur(beat.id, 'visual_16x9'), v9 = idx.cur(beat.id, 'visual_9x16');
  const busy = useJobs().filter((j) => j.owner_id === beat.id && j.status !== 'done' && j.status !== 'error').length;
  const drop = useDrop((files) => uploadToBeat(beat, files));
  return (
    <article className={cls('card q-card', drop.over && 'dropping')} {...drop.props} data-testid="queue-card" data-beat={beat.id}>
      <Link to={`/beats/${beat.id}`} className="row top">
        <Cover file={beat.cover_file_id ? idx.files.get(beat.cover_file_id) : null} title={beat.title} />
        <div className="grow">
          <div className="beat-title ellipsis">{beat.title}</div>
          <div className="row wrap" style={{ gap: 10, marginTop: 5 }}><BeatMeta beat={beat} /><span className="tiny muted">{ago(beat.created_at)}</span></div>
          <div style={{ marginTop: 6 }}><Tags items={beat.moods.slice(0, 4)} /></div>
        </div>
        {beat.claimed_by && <Avatar who={beat.claimed_by} me={beat.claimed_by === st.me} small />}
      </Link>
      {beat.changes_requested_at && beat.status === 'in_visuals' ? <div className="note amber small"><span className="label" style={{ color: 'var(--amber)' }}>Change this</span><p style={{ marginTop: 4 }}>{beat.changes_note}</p></div> : null}
      {beat.vibe && <div className="note small" data-testid="queue-vibe">{beat.vibe}</div>}
      {audio && <WavePlayer file={audio} mini />}
      {beat.status === 'in_visuals' && (
        <div className="row" style={{ gap: 6 }}>
          <span className={cls('chip sm', v16 && 'on')}>16:9 {v16 ? `v${v16.version}` : 'missing'}</span>
          <span className={cls('chip sm', v9 && 'on')}>9:16 {v9 ? `v${v9.version}` : 'missing'}</span>
          {busy > 0 && <span className="tiny hot mono">Uploading {busy}</span>}
        </div>
      )}
      <div className="row wrap">
        {beat.status === 'uploaded'
          ? <button className="btn small grow" onClick={() => act('beat.claim', { id: beat.id }, patchBeat(beat.id, { status: 'in_visuals', claimed_by: st.me, claimed_at: Date.now() }))} data-testid="claim"><Hand />Claim</button>
          : <PickFiles onFiles={(f) => uploadToBeat(beat, f)} multiple accept=".mp4,.mov,.webm" className="btn small grow" testid="queue-pick"><Upload />Add visuals</PickFiles>}
        {audio && <button className="btn small ghost grow" onClick={() => downloadFile(audio)} data-testid="queue-download"><Download />Download beat</button>}
      </div>
      {beat.status !== 'uploaded' && <p className="tiny muted">Drop the videos on this card. 16:9 and 9:16 sort themselves. {beat.claimed_by && beat.claimed_by !== st.me ? `${NAMES[beat.claimed_by]} claimed it.` : ''}</p>}
    </article>
  );
}

export default function Queue() {
  const st = useAppState();
  useSeen('queue');
  const q = queueBuckets(st);
  // on a phone the columns are tabs: open on the first one that has something in it
  const [tab, setTab] = useState<'0' | '1' | '2'>(() => (q.waiting.length ? '0' : q.progress.length ? '1' : q.changes.length ? '2' : '0'));
  const cols = [
    { title: 'Waiting', list: q.waiting, empty: 'No beats are waiting for visuals.' },
    { title: 'In progress', list: q.progress, empty: 'Claim a beat and it moves here.' },
    { title: 'Changes requested', list: q.changes, empty: 'Nothing was sent back.' },
  ];
  const total = q.waiting.length + q.progress.length + q.changes.length;
  return (
    <>
      <PageHead title="Visuals queue" sub="Beats that still need their 16:9 and 9:16 visuals. Claim one, grab the audio, then drop the videos back on its card." />
      {total === 0 ? (
        <Empty title="The queue is clear" action={<button className="btn" onClick={() => openAddBeat()}>Add a beat</button>}>Every beat has its visuals. New beats land here the moment they are uploaded.</Empty>
      ) : (
        <>
          <div className="cols-tabs"><Tabs label="Queue columns" value={tab} onChange={setTab} items={cols.map((c, i) => ({ id: String(i) as '0', label: c.title, count: c.list.length }))} /></div>
          <div className="cols" data-tab={tab}>
            {cols.map((c, i) => (
              <section className="col" key={c.title} data-testid={`col-${i}`} aria-label={c.title}>
                <div className="col-head"><h2>{c.title}</h2><span className="data"><b>{c.list.length}</b></span></div>
                {c.list.map((b) => <QueueCard key={b.id} beat={b} />)}
                {!c.list.length && <p className="small muted" style={{ padding: '18px 4px' }}>{c.empty}</p>}
              </section>
            ))}
          </div>
        </>
      )}
    </>
  );
}
