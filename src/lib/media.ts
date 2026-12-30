/** Made in the browser on upload: a video frame or resized image as the thumbnail, audio waveform peaks, and a BPM estimate. */
import { aspectOf } from './util';

export interface MediaInfo { thumb?: Blob; duration_s?: number; width?: number; height?: number; aspect?: string; peaks?: number[] }

const MAX = 640;
const canvasBlob = (c: HTMLCanvasElement, q = 0.8): Promise<Blob | undefined> => new Promise((r) => c.toBlob((b) => r(b || undefined), 'image/jpeg', q));
function fit(w: number, h: number, max = MAX) {
  const s = Math.min(1, max / Math.max(w, h));
  return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))];
}

export async function makeMedia(file: Blob, kind: string, name = ''): Promise<MediaInfo> {
  try {
    if (kind === 'video') return await videoInfo(file);
    if (kind === 'image') return await imageInfo(file);
    if (kind === 'audio') return await audioInfo(file, name);
  } catch { /* a file the browser cannot read still uploads fine */ }
  return {};
}

/** Pixel size and duration of a video without drawing a frame (used to pick the 16:9 or 9:16 slot). */
export function videoSize(file: Blob): Promise<{ width: number; height: number; duration: number } | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    const done = (r: { width: number; height: number; duration: number } | null) => { clearTimeout(to); URL.revokeObjectURL(url); v.removeAttribute('src'); v.load(); resolve(r); };
    const to = setTimeout(() => done(null), 15000);
    v.muted = true; v.preload = 'metadata';
    v.onloadedmetadata = () => done(v.videoWidth ? { width: v.videoWidth, height: v.videoHeight, duration: v.duration } : null);
    v.onerror = () => done(null);
    v.src = url;
  });
}

function videoInfo(file: Blob): Promise<MediaInfo> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
    let done = false;
    const finish = (r: MediaInfo) => { if (done) return; done = true; clearTimeout(to); URL.revokeObjectURL(url); v.removeAttribute('src'); v.load(); resolve(r); };
    const to = setTimeout(() => finish({ duration_s: Number.isFinite(v.duration) ? v.duration : undefined, width: v.videoWidth || undefined, height: v.videoHeight || undefined, aspect: aspectOf(v.videoWidth, v.videoHeight) }), 20000);
    v.onerror = () => finish({});
    v.onloadedmetadata = () => {
      // visualizers often open on black: take the frame a third of the way in
      const d = v.duration || 2;
      try { v.currentTime = d > 9 ? d * 0.33 : Math.min(1, d / 2); } catch { finish({ duration_s: v.duration }); }
    };
    v.onseeked = async () => {
      const W = v.videoWidth, H = v.videoHeight;
      const info: MediaInfo = { duration_s: v.duration, width: W, height: H, aspect: aspectOf(W, H) };
      try {
        const [w, h] = fit(W, H);
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d')!.drawImage(v, 0, 0, w, h);
        info.thumb = await canvasBlob(c);
      } catch { /* decode error */ }
      finish(info);
    };
  });
}

async function imageInfo(file: Blob): Promise<MediaInfo> {
  const bmp = await createImageBitmap(file);
  const [w, h] = fit(bmp.width, bmp.height);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
  return { width: bmp.width, height: bmp.height, aspect: aspectOf(bmp.width, bmp.height), thumb: await canvasBlob(c, 0.85) };
}

const BARS = 180;

async function audioInfo(file: Blob, name: string): Promise<MediaInfo> {
  let peaks: number[] | undefined; let duration: number | undefined;
  if (/\.wav$/i.test(name) || file.type.includes('wav')) {
    try { ({ peaks, duration } = await wavPeaks(file)); } catch { /* not plain PCM: decode below */ }
  }
  if (!peaks && file.size < 120 * 1024 * 1024) {
    const buf = await decode(file);
    if (buf) { duration = buf.duration; peaks = peaksFrom([buf.getChannelData(0)], buf.length); }
  }
  if (duration == null) duration = await mediaDuration(file);
  return { duration_s: duration, peaks, thumb: peaks ? await waveThumb(peaks) : undefined };
}

async function decode(file: Blob): Promise<AudioBuffer | null> {
  try {
    const Ctx = window.OfflineAudioContext || (window as any).webkitOfflineAudioContext;
    return await new Ctx(1, 2, 44100).decodeAudioData(await file.arrayBuffer());
  } catch { return null; }
}

function mediaDuration(file: Blob): Promise<number | undefined> {
  return new Promise((res) => {
    const a = document.createElement('audio');
    const u = URL.createObjectURL(file);
    const t = setTimeout(() => { URL.revokeObjectURL(u); res(undefined); }, 8000);
    a.preload = 'metadata';
    a.onloadedmetadata = () => { clearTimeout(t); URL.revokeObjectURL(u); res(Number.isFinite(a.duration) ? a.duration : undefined); };
    a.onerror = () => { clearTimeout(t); URL.revokeObjectURL(u); res(undefined); };
    a.src = u;
  });
}

export function peaksFrom(chs: Float32Array[], length: number, bars = BARS): number[] {
  const step = Math.max(1, Math.floor(length / bars));
  const out: number[] = [];
  for (let b = 0; b < bars; b++) {
    let m = 0;
    const start = b * step, end = Math.min(length, start + step);
    for (const ch of chs) for (let i = start; i < end; i += 16) { const v = Math.abs(ch[i]); if (v > m) m = v; }
    out.push(m);
  }
  const max = Math.max(...out, 0.0001);
  return out.map((v) => Math.round((v / max) * 1000) / 1000);
}

interface WavFmt { format: number; ch: number; rate: number; bits: number }
async function wavHeader(file: Blob) {
  const head = new DataView(await file.slice(0, 8192).arrayBuffer());
  const tag = (o: number) => String.fromCharCode(head.getUint8(o), head.getUint8(o + 1), head.getUint8(o + 2), head.getUint8(o + 3));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('not wav');
  let o = 12, fmt: WavFmt | null = null, dataStart = 0, dataLen = 0;
  while (o + 8 <= head.byteLength) {
    const id = tag(o), len = head.getUint32(o + 4, true);
    if (id === 'fmt ') fmt = { format: head.getUint16(o + 8, true), ch: head.getUint16(o + 10, true), rate: head.getUint32(o + 12, true), bits: head.getUint16(o + 22, true) };
    if (id === 'data') { dataStart = o + 8; dataLen = Math.min(len, file.size - dataStart); break; }
    o += 8 + len + (len % 2);
  }
  if (!fmt || !dataStart || !fmt.ch || !fmt.rate) throw new Error('bad wav');
  const bps = fmt.bits / 8, frame = bps * fmt.ch;
  return { fmt, dataStart, bps, frame, frames: Math.floor(dataLen / frame) };
}
function sample(dv: DataView, i: number, fmt: WavFmt, bps: number): number {
  if (fmt.format === 3 && bps === 4) return dv.getFloat32(i, true);
  if (bps === 2) return dv.getInt16(i, true) / 32768;
  if (bps === 3) return (dv.getUint8(i) | (dv.getUint8(i + 1) << 8) | (dv.getInt8(i + 2) << 16)) / 8388608;
  if (bps === 4) return dv.getInt32(i, true) / 2147483648;
  if (bps === 1) return (dv.getUint8(i) - 128) / 128;
  return 0;
}

/** Peaks from a (possibly huge) PCM WAV, read in slices without decoding the whole file. */
export async function wavPeaks(file: Blob, bars = BARS) {
  const { fmt, dataStart, bps, frame, frames } = await wavHeader(file);
  const per = Math.max(1, Math.floor(frames / bars));
  const peaks: number[] = [];
  for (let b = 0; b < bars; b++) {
    const off = dataStart + b * per * frame;
    const len = Math.min(65536 - (65536 % frame), per * frame, file.size - off);
    if (len <= 0) { peaks.push(0); continue; }
    const dv = new DataView(await file.slice(off, off + len).arrayBuffer());
    let m = 0;
    for (let i = 0; i + bps <= dv.byteLength; i += frame * 4) { const v = Math.abs(sample(dv, i, fmt, bps)); if (v > m) m = v; }
    peaks.push(m);
  }
  const max = Math.max(...peaks, 0.0001);
  return { peaks: peaks.map((v) => Math.round((v / max) * 1000) / 1000), duration: frames / fmt.rate };
}

async function waveThumb(peaks: number[]): Promise<Blob | undefined> {
  const c = document.createElement('canvas');
  c.width = 640; c.height = 360;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0d0d0e'; g.fillRect(0, 0, 640, 360);
  const glow = g.createRadialGradient(320, 300, 20, 320, 300, 380);
  glow.addColorStop(0, 'rgba(229,49,40,.22)'); glow.addColorStop(1, 'rgba(229,49,40,0)');
  g.fillStyle = glow; g.fillRect(0, 0, 640, 360);
  g.fillStyle = '#ff4a3d'; g.shadowColor = 'rgba(229,49,40,.8)'; g.shadowBlur = 10;
  const n = peaks.length, bw = 560 / n;
  peaks.forEach((p, i) => { const h = Math.max(3, p * 200); g.fillRect(40 + i * bw, 180 - h / 2, Math.max(1, bw - 1.2), h); });
  return canvasBlob(c);
}

// ---------- BPM estimate ----------
/** Up to `seconds` of mono audio from the middle of the file, at a low sample rate. */
async function monoExcerpt(file: Blob, seconds = 40): Promise<{ data: Float32Array; rate: number } | null> {
  try {
    const { fmt, dataStart, bps, frame, frames } = await wavHeader(file);
    const take = Math.min(frames, Math.floor(seconds * fmt.rate));
    const first = Math.max(0, Math.floor((frames - take) / 2));
    const dv = new DataView(await file.slice(dataStart + first * frame, dataStart + (first + take) * frame).arrayBuffer());
    const hop = Math.max(1, Math.round(fmt.rate / 11025));
    const out = new Float32Array(Math.floor(take / hop));
    for (let i = 0; i < out.length; i++) { const o = i * hop * frame; if (o + bps > dv.byteLength) break; out[i] = sample(dv, o, fmt, bps); }
    return { data: out, rate: fmt.rate / hop };
  } catch { /* not PCM WAV */ }
  if (file.size > 60 * 1024 * 1024) return null;
  const buf = await decode(file);
  if (!buf) return null;
  const ch = buf.getChannelData(0);
  const take = Math.min(ch.length, Math.floor(seconds * buf.sampleRate));
  const first = Math.floor((ch.length - take) / 2);
  const hop = Math.max(1, Math.round(buf.sampleRate / 11025));
  const out = new Float32Array(Math.floor(take / hop));
  for (let i = 0; i < out.length; i++) out[i] = ch[first + i * hop];
  return { data: out, rate: buf.sampleRate / hop };
}

/** Tempo from the autocorrelation of the onset envelope. Pure, so it can be tested without a browser. */
export function tempoOf(data: Float32Array, rate: number): number | null {
  const win = Math.max(1, Math.round(rate / 100)); // 10 ms frames
  const n = Math.floor(data.length / win);
  if (n < 600) return null; // under 6 seconds
  const env = new Float32Array(n);
  for (let i = 0; i < n; i++) { let e = 0; for (let j = 0; j < win; j++) { const v = data[i * win + j]; e += v * v; } env[i] = Math.sqrt(e / win); }
  const flux = new Float32Array(n); let mean = 0;
  for (let i = 1; i < n; i++) { flux[i] = Math.max(0, env[i] - env[i - 1]); mean += flux[i]; }
  mean /= n;
  if (mean < 1e-6) return null;
  for (let i = 0; i < n; i++) flux[i] -= mean;
  const fps = rate / win;
  let best = 0, bestScore = -Infinity;
  for (let bpm = 60; bpm <= 185; bpm += 0.5) {
    const lag = (60 / bpm) * fps;
    let score = 0;
    for (const [mult, weight] of [[1, 1], [2, 0.5], [4, 0.25]] as const) {
      const L = lag * mult, l0 = Math.floor(L), frac = L - l0;
      let acc = 0;
      for (let i = 0; i + l0 + 1 < n; i++) acc += flux[i] * (flux[i + l0] * (1 - frac) + flux[i + l0 + 1] * frac);
      score += weight * acc / (n - l0);
    }
    // a gentle preference for the range most beats live in
    score *= 1 - 0.25 * Math.abs(Math.log2(bpm / 130));
    if (score > bestScore) { bestScore = score; best = bpm; }
  }
  return bestScore > 0 ? Math.round(best) : null;
}

export async function estimateBpm(file: Blob): Promise<number | null> {
  try {
    const ex = await monoExcerpt(file);
    return ex ? tempoOf(ex.data, ex.rate) : null;
  } catch { return null; }
}

export async function blobToBase64(b: Blob): Promise<string> {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
