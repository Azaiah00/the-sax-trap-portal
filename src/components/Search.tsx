import { FileAudio, Lightbulb, Link2, Music2, Search as SearchIcon, Disc3 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { slotLabel } from '../../shared/brand';
import { closeSearch } from '../lib/sheets';
import { useAppState } from '../lib/store';
import { cls } from '../lib/util';

interface Hit { key: string; icon: typeof Music2; title: string; sub: string; to: string; hay: string }

export default function Search() {
  const st = useAppState();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const list = useRef<HTMLDivElement>(null);

  const all = useMemo<Hit[]>(() => {
    const beats = new Map(st.beats.map((b) => [b.id, b]));
    const out: Hit[] = [];
    for (const b of st.beats) out.push({ key: 'b' + b.id, icon: Music2, title: b.title, sub: ['Beat', b.bpm ? `${b.bpm} BPM` : '', b.musical_key || '', ...b.moods].filter(Boolean).join(' / '), to: `/beats/${b.id}`, hay: [b.title, b.musical_key, b.bpm, ...b.moods, ...b.genres, b.vibe, b.notes].join(' ') });
    for (const l of st.links) out.push({ key: 'l' + l.id, icon: Link2, title: l.label || l.platform || l.url, sub: ['Link', l.platform, l.handle].filter(Boolean).join(' / '), to: l.scope === 'beat' && l.owner_id ? `/beats/${l.owner_id}` : '/links', hay: [l.label, l.platform, l.url, l.handle, l.notes].join(' ') });
    for (const i of st.ideas) out.push({ key: 'i' + i.id, icon: Lightbulb, title: i.title, sub: ['Idea', ...i.tags].join(' / '), to: `/ideas#${i.id}`, hay: [i.title, i.body, ...i.tags].join(' ') });
    for (const r of st.releases) out.push({ key: 'r' + r.id, icon: Disc3, title: r.title, sub: 'Release', to: `/releases/${r.id}`, hay: [r.title, r.notes, r.kind].join(' ') });
    for (const f of st.files) {
      const b = f.owner_type === 'beat' && f.owner_id ? beats.get(f.owner_id) : null;
      if (!b) continue;
      out.push({ key: 'f' + f.id, icon: FileAudio, title: f.name, sub: `File / ${slotLabel(f.slot)} / ${b.title}`, to: `/beats/${b.id}`, hay: [f.name, f.label, slotLabel(f.slot)].join(' ') });
    }
    return out.map((h) => ({ ...h, hay: h.hay.toLowerCase() }));
  }, [st]);

  const hits = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return all.filter((h) => h.key[0] === 'b').slice(0, 8);
    return all.filter((h) => words.every((w) => h.hay.includes(w))).slice(0, 40);
  }, [q, all]);
  useEffect(() => { setSel(0); }, [q]);
  useEffect(() => { list.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); }, [sel]);
  useEffect(() => { const o = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = o; }; }, []);

  const go = (h?: Hit) => { if (!h) return; closeSearch(); nav(h.to); };
  return (
    <div className="scrim pal" onMouseDown={(e) => { if (e.target === e.currentTarget) closeSearch(); }}>
      <div className="modal palette" role="dialog" aria-modal="true" aria-label="Search">
        <div className="palette-input">
          <SearchIcon size={18} strokeWidth={1.5} className="muted" aria-hidden="true" />
          <input
            autoFocus value={q} placeholder="Search beats, links, ideas, files" aria-label="Search" data-testid="search-input"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') closeSearch();
              if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(hits.length - 1, s + 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
              if (e.key === 'Enter') go(hits[sel]);
            }}
          />
          <button className="btn small quiet" onClick={closeSearch}>Close</button>
        </div>
        <div className="palette-list" ref={list} role="listbox" aria-label="Results">
          {hits.map((h, i) => (
            <button key={h.key} role="option" aria-selected={i === sel} className={cls('palette-item', i === sel && 'on')} onMouseEnter={() => setSel(i)} onClick={() => go(h)} data-testid="search-hit">
              <h.icon aria-hidden="true" />
              <span className="grow"><span className="ellipsis" style={{ display: 'block', fontWeight: 600 }}>{h.title}</span><span className="tiny muted ellipsis" style={{ display: 'block' }}>{h.sub}</span></span>
            </button>
          ))}
          {!hits.length && <p className="muted" style={{ padding: 18, textAlign: 'center' }}>{q ? `Nothing matches "${q}".` : 'Nothing here yet. Add a beat to get started.'}</p>}
        </div>
      </div>
    </div>
  );
}
