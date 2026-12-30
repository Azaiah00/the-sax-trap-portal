/** "Show me around": a short spotlight walk through the navigation. */
import { useEffect, useLayoutEffect, useState } from 'react';
import { endTour } from '../lib/sheets';

const STEPS: { sel: string[]; title: string; body: string }[] = [
  { sel: ['add'], title: 'Add a beat', body: 'Pick or drop the audio. The upload starts at once and the title comes from the file name. Fill in the rest while it uploads.' },
  { sel: ['queue', 'm-queue'], title: 'Visuals queue', body: 'Every beat that still needs visuals. Claim one, download the beat, then drop the 16:9 and 9:16 videos back on its card.' },
  { sel: ['beats', 'm-beats'], title: 'Beats', body: 'Open a beat to play it, see both visuals side by side, approve them or ask for changes, and leave comments on an exact second.' },
  { sel: ['post', 'm-post'], title: 'Ready to post', body: 'Approved beats land here with the right file and caption for each platform. Set dates, copy, download, mark posted.' },
  { sel: ['links', 'm-more'], title: 'Links', body: 'Every label link in one place. Copy one, or copy them all as a clean block for a bio or a description.' },
  { sel: ['search'], title: 'Search', body: 'Press / anywhere to find a beat, link, idea or file.' },
];

const visible = (el: Element | null): el is HTMLElement => !!el && (el as HTMLElement).offsetParent !== null;

export default function Tour() {
  const [i, setI] = useState(0);
  const [box, setBox] = useState<DOMRect | null>(null);
  const step = STEPS[i];
  useLayoutEffect(() => {
    const find = () => {
      const el = step.sel.map((s) => document.querySelector(`[data-tour="${s}"]`)).find(visible);
      setBox(el ? el.getBoundingClientRect() : null);
    };
    find();
    window.addEventListener('resize', find);
    return () => window.removeEventListener('resize', find);
  }, [step]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') endTour(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const next = () => (i + 1 < STEPS.length ? setI(i + 1) : endTour());
  const vw = window.innerWidth, vh = window.innerHeight;
  const cardW = Math.min(320, vw - 24);
  let left = 12, top = vh / 2 - 90;
  if (box) {
    left = Math.max(12, Math.min(vw - cardW - 12, box.left + box.width / 2 - cardW / 2));
    if (box.right + cardW + 24 < vw && box.height > 30 && box.left < 260) { left = box.right + 14; top = Math.max(12, Math.min(vh - 200, box.top - 10)); }
    else top = box.top > vh / 2 ? Math.max(12, box.top - 196) : box.bottom + 14;
  }
  return (
    <>
      {box && <div className="tour-hole" style={{ left: box.left - 5, top: box.top - 5, width: box.width + 10, height: box.height + 10 }} />}
      {!box && <div className="scrim top" style={{ zIndex: 89 }} />}
      <div className="card tour-card" role="dialog" aria-label="Show me around" style={{ left, top, width: cardW }}>
        <span className="label">{i + 1} of {STEPS.length}</span>
        <h2 className="display" style={{ fontSize: 22 }}>{step.title}</h2>
        <p className="muted small">{step.body}</p>
        <div className="row between">
          <button className="btn small quiet" onClick={endTour}>Skip</button>
          <button className="btn small" onClick={next} autoFocus>{i + 1 < STEPS.length ? 'Next' : 'Done'}</button>
        </div>
      </div>
    </>
  );
}
