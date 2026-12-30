/** The waveform player for beats and the video box for visuals. One thing plays at a time. */
import { Film, Loader2, Pause, Play } from 'lucide-react';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { FileRec } from '../../shared/types';
import { claimPlayback, thumbOf, useMediaSrc } from '../lib/files';
import { cls, fmtDur } from '../lib/util';

export interface PlayerHandle { seek: (s: number) => void; time: () => number }

const FLAT = Array.from({ length: 120 }, (_, i) => 0.22 + 0.1 * Math.sin(i * 0.7) ** 2);

export const WavePlayer = forwardRef<PlayerHandle, { file: FileRec; mini?: boolean; onTime?: (t: number) => void }>(function WavePlayer({ file, mini, onTime }, ref) {
  const audio = useRef<HTMLAudioElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [want, setWant] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(file.duration_s || 0);
  const [busy, setBusy] = useState(false);
  const pendingSeek = useRef<number | null>(null);
  const autoplay = useRef(false);
  const { url, error, refresh } = useMediaSrc(file.id, want);
  const peaks = file.peaks?.length ? file.peaks : FLAT;
  const frac = dur ? Math.min(1, t / dur) : 0;

  useEffect(() => {
    const c = canvas.current, b = box.current;
    if (!c || !b) return;
    const draw = () => {
      const w = b.clientWidth, h = b.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
      if (!w || !h) return;
      c.width = w * dpr; c.height = h * dpr;
      const g = c.getContext('2d')!;
      g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
      const n = Math.max(24, Math.min(peaks.length, Math.floor(w / 3)));
      const bw = w / n;
      for (let i = 0; i < n; i++) {
        const p = peaks[Math.floor((i / n) * peaks.length)] || 0;
        const bh = Math.max(2, p * (h - 4));
        g.fillStyle = i / n < frac ? '#ff4a3d' : '#f4efe9';
        g.globalAlpha = i / n < frac ? 1 : 0.42;
        g.fillRect(i * bw, (h - bh) / 2, Math.max(1, bw - 1), bh);
      }
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(b);
    return () => ro.disconnect();
  }, [peaks, frac]);

  // a fresh URL arrived (first load, or after the ten-minute link expired): restore position and carry on
  useEffect(() => {
    const a = audio.current;
    if (!a || !url) return;
    const go = () => {
      if (pendingSeek.current != null) { try { a.currentTime = pendingSeek.current; } catch { /* not seekable yet */ } pendingSeek.current = null; }
      if (autoplay.current) { autoplay.current = false; claimPlayback(a); a.play().catch(() => setBusy(false)); }
    };
    if (a.readyState >= 1) go(); else a.addEventListener('loadedmetadata', go, { once: true });
  }, [url]);

  const toggle = () => {
    const a = audio.current;
    if (!url || !a) { autoplay.current = true; setBusy(true); setWant(true); return; }
    if (a.paused) { claimPlayback(a); setBusy(true); a.play().catch(() => setBusy(false)); } else a.pause();
  };
  const seekTo = (sec: number, play = false) => {
    const a = audio.current;
    setT(sec);
    if (!url || !a || a.readyState < 1) { pendingSeek.current = sec; if (play) autoplay.current = true; setWant(true); return; }
    a.currentTime = sec;
    if (play && a.paused) { claimPlayback(a); a.play().catch(() => {}); }
  };
  useImperativeHandle(ref, () => ({ seek: (s) => seekTo(s, true), time: () => audio.current?.currentTime ?? t }), [url, t]); // eslint-disable-line

  const fromPointer = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (dur || 0);
  };
  const drag = useRef(false);

  return (
    <div className={cls('wave-player', mini && 'mini')} data-testid="wave-player" data-file={file.id}>
      <button className="wave-play" onClick={toggle} aria-label={playing ? `Pause ${file.name}` : `Play ${file.name}`} data-testid="play">
        {busy && !playing ? <Loader2 className="spin" /> : playing ? <Pause /> : <Play style={{ marginLeft: 2 }} />}
      </button>
      <div className="grow">
        <div
          className="wave" ref={box} role="slider" tabIndex={0} aria-label="Seek" aria-valuemin={0} aria-valuemax={Math.round(dur)} aria-valuenow={Math.round(t)} aria-valuetext={`${fmtDur(t)} of ${fmtDur(dur)}`} data-testid="wave"
          onPointerDown={(e) => { if (!dur) return; drag.current = true; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); seekTo(fromPointer(e)); }}
          onPointerMove={(e) => { if (drag.current) seekTo(fromPointer(e)); }}
          onPointerUp={() => { drag.current = false; }}
          onKeyDown={(e) => { if (e.key === 'ArrowRight') seekTo(Math.min(dur, t + 5)); if (e.key === 'ArrowLeft') seekTo(Math.max(0, t - 5)); if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(); } }}
        >
          <canvas ref={canvas} />
          {frac > 0 && <span className="wave-head" style={{ left: `${frac * 100}%` }} />}
        </div>
        {!mini && <div className="wave-time"><span data-testid="time">{fmtDur(t)}</span><span>{error ? error : fmtDur(dur)}</span></div>}
      </div>
      {mini && <span className="data">{fmtDur(playing || t ? t : dur)}</span>}
      <audio
        ref={audio} src={url} preload="metadata" data-testid="audio"
        onPlay={() => { setPlaying(true); setBusy(false); }} onPause={() => { setPlaying(false); setBusy(false); }} onEnded={() => { setPlaying(false); setT(0); }}
        onTimeUpdate={(e) => { const x = e.currentTarget.currentTime; setT(x); onTime?.(x); }}
        onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d) && d > 0) setDur(d); }}
        onWaiting={() => setBusy(true)} onPlaying={() => setBusy(false)}
        onError={async (e) => {
          // most likely the signed link ran out mid-listen: fetch a new one and pick up where we were
          const a = e.currentTarget; const was = !a.paused || playing;
          pendingSeek.current = a.currentTime || t; autoplay.current = was;
          if (!(await refresh())) { setBusy(false); setPlaying(false); }
        }}
      />
    </div>
  );
});

/** A visual: poster first, the video loads only when played. */
export function VideoBox({ file, ratio, tag }: { file?: FileRec | null; ratio: '16 / 9' | '9 / 16'; tag?: string }) {
  const [want, setWant] = useState(false);
  const ref = useRef<HTMLVideoElement>(null);
  const resume = useRef<number | null>(null);
  const { url, refresh } = useMediaSrc(file?.id, want);
  useEffect(() => { setWant(false); }, [file?.id]);
  const poster = thumbOf(file);
  return (
    <div className="thumb" style={{ ['--ar' as any]: ratio }} data-testid={`video-${ratio === '16 / 9' ? '16x9' : '9x16'}`}>
      {!file && <span className="ph"><Film /></span>}
      {file && !url && poster && <img src={poster} alt={`Frame from ${file.name}`} loading="lazy" />}
      {file && !url && !poster && <span className="ph"><Film /></span>}
      {file && url && (
        <video
          ref={ref} src={url} poster={poster} controls playsInline autoPlay preload="metadata"
          onPlay={(e) => claimPlayback(e.currentTarget)}
          onLoadedMetadata={(e) => { if (resume.current != null) { e.currentTarget.currentTime = resume.current; resume.current = null; } }}
          onError={(e) => { resume.current = e.currentTarget.currentTime; refresh(); }}
        />
      )}
      {file && !url && <button className="play" onClick={() => setWant(true)} aria-label={`Play ${file.name}`}>{want ? <Loader2 className="spin" /> : <Play />}</button>}
      {tag && <span className="tag">{tag}</span>}
      {file && !url && file.duration_s ? <span className="tag r">{fmtDur(file.duration_s)}</span> : null}
    </div>
  );
}
