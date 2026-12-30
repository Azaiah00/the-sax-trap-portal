/**
 * Add beats. Built for a phone: pick or drop the audio and the beat exists. The upload starts at
 * once, the title comes from the file name, and the BPM is estimated in the browser while the
 * rest is filled in. Several files make several beats.
 */
import { AudioLines, FileArchive, ImagePlus, Loader2, Tag, UploadCloud } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ACCEPT } from '../../shared/brand';
import { kindOf, titleFromFile } from '../../shared/pipeline';
import { estimateBpm } from '../lib/media';
import { closeAddBeat } from '../lib/sheets';
import { act, useAppState } from '../lib/store';
import { toast } from '../lib/toast';
import { enqueueUpload } from '../lib/upload';
import { cls, fmtBytes, uuid } from '../lib/util';
import { BeatFields, SLOT_ACCEPT, type BeatForm } from './BeatBits';
import { Modal, PickFiles, useDrop } from './ui';

interface Draft extends BeatForm { id: string; file: string; size: number; estimating: boolean; estimated: number | null; touchedBpm: boolean; extras: string[] }
const AUDIO = ACCEPT.audio.map((e) => '.' + e).join(',');

export default function AddBeat({ initial }: { initial: File[] }) {
  const st = useAppState();
  const nav = useNavigate();
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [open, setOpen] = useState(0);
  const started = useRef(false);
  // tempo estimates still running, so Save can wait for them instead of losing the number
  const pending = useRef(new Map<string, Promise<number | null>>());
  const patch = (id: string, p: Partial<Draft>) => setDrafts((ds) => ds.map((d) => (d.id === id ? { ...d, ...p } : d)));

  const add = (files: File[]) => {
    const audio = files.filter((f) => kindOf(f.name, f.type) === 'audio');
    if (audio.length < files.length) toast('Only audio files start a beat. Add covers, stems and visuals on the beat after.', 'error');
    for (const file of audio) {
      const id = uuid(); const title = titleFromFile(file.name);
      setDrafts((ds) => [...ds, { id, file: file.name, size: file.size, title, bpm: '', musical_key: '', genres: [], moods: [], vibe: '', release_id: '', estimating: true, estimated: null, touchedBpm: false, extras: [] }]);
      act('beat.create', { id, title }).then((ok) => { if (ok) enqueueUpload(file, { owner_type: 'beat', owner_id: id, slot: 'beat_audio' }); });
      const est = estimateBpm(file);
      pending.current.set(id, est);
      est.then((bpm) => setDrafts((ds) => ds.map((d) => (d.id !== id ? d : { ...d, estimating: false, estimated: bpm, bpm: !d.touchedBpm && !d.bpm && bpm ? String(bpm) : d.bpm }))));
    }
  };
  useEffect(() => { if (!started.current && initial.length) { started.current = true; add(initial); } }, []); // eslint-disable-line
  const drop = useDrop(add);

  const extra = (d: Draft, slot: 'cover' | 'beat_tagged' | 'stems', files: File[]) => {
    enqueueUpload(files[0], { owner_type: 'beat', owner_id: d.id, slot });
    patch(d.id, { extras: [...d.extras.filter((x) => !x.startsWith(slot)), `${slot}:${files[0].name}`] });
  };

  const save = async () => {
    const list = drafts;
    closeAddBeat();
    for (const d of list) {
      // saved before the tempo estimate came back: use it unless the BPM box was touched
      let bpm: number | null = d.bpm ? Number(d.bpm) : null;
      if (bpm == null && !d.touchedBpm && d.estimating) bpm = await Promise.race([pending.current.get(d.id) ?? null, new Promise<null>((r) => setTimeout(() => r(null), 8000))]);
      await act('beat.update', { id: d.id, patch: { title: d.title.trim() || titleFromFile(d.file), bpm, musical_key: d.musical_key || null, genres: d.genres, moods: d.moods, vibe: d.vibe } });
      if (d.release_id) await act('release.beats', { id: d.release_id, beatIds: [...st.beats.filter((b) => b.release_id === d.release_id).sort((a, b) => a.release_sort - b.release_sort).map((b) => b.id), d.id] });
    }
    if (list.length === 1) nav(`/beats/${list[0].id}`); else if (list.length) { toast(`${list.length} beats added`, 'success'); nav('/beats'); }
  };

  return (
    <Modal
      title={drafts.length > 1 ? `Add ${drafts.length} beats` : 'Add a beat'} onClose={closeAddBeat} wide
      foot={drafts.length ? <><PickFiles onFiles={add} multiple accept={AUDIO} className="btn ghost">Add another</PickFiles><button className="btn" onClick={save} data-testid="add-save">{drafts.length > 1 ? 'Save all' : 'Save'}</button></> : undefined}
    >
      {!drafts.length && (
        <div className={cls('drop-zone', drop.over && 'over')} {...drop.props} data-testid="add-drop">
          <UploadCloud />
          <p><b style={{ color: 'var(--bone)' }}>Pick or drop the audio.</b><br />WAV, MP3, M4A, FLAC or AIFF, up to 5 GB each. Several files make several beats.</p>
          <PickFiles onFiles={add} multiple accept={AUDIO} className="btn" testid="add-file">Choose audio</PickFiles>
        </div>
      )}
      {drafts.length > 0 && <p className="muted small">The upload has started and keeps going while you fill this in. Everything here can be changed later.</p>}
      {drafts.map((d, i) => (
        <section className="card pad stack" key={d.id} data-testid="draft">
          <button className="row between" style={{ background: 'none', border: 0, padding: 0, textAlign: 'left', width: '100%' }} onClick={() => setOpen(open === i ? -1 : i)} aria-expanded={open === i || drafts.length === 1}>
            <span className="row grow"><AudioLines size={18} strokeWidth={1.5} className="hot" aria-hidden="true" /><span className="ellipsis" style={{ fontWeight: 600 }}>{d.title || d.file}</span></span>
            <span className="data">{fmtBytes(d.size)}</span>
          </button>
          {(open === i || drafts.length === 1) && (
            <>
              <BeatFields
                f={d} releases={st.releases}
                up={(p) => patch(d.id, { ...p, ...(p.bpm !== undefined ? { touchedBpm: true } : {}) })}
                bpmNote={d.estimating ? 'Listening for the tempo' : d.estimated ? (String(d.estimated) === d.bpm ? `Estimate from the audio: ${d.estimated}. Change it if it is off.` : `The audio sounds like ${d.estimated} BPM.`) : 'Could not estimate the tempo. Type it in.'}
              />
              <div className="row wrap">
                <PickFiles onFiles={(f) => extra(d, 'cover', f)} accept={SLOT_ACCEPT.cover}><ImagePlus />Cover</PickFiles>
                <PickFiles onFiles={(f) => extra(d, 'beat_tagged', f)} accept={SLOT_ACCEPT.beat_tagged}><Tag />Tagged version</PickFiles>
                <PickFiles onFiles={(f) => extra(d, 'stems', f)} accept=".zip"><FileArchive />Stems zip</PickFiles>
                {d.estimating && <Loader2 size={16} className="spin muted" aria-hidden="true" />}
              </div>
              {d.extras.length > 0 && <p className="tiny muted">Also uploading: {d.extras.map((x) => x.split(':')[1]).join(', ')}</p>}
            </>
          )}
        </section>
      ))}
    </Modal>
  );
}
