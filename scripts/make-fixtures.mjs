// Builds the media the end-to-end tests upload. Nothing here is committed (see .gitignore).
// Needs ffmpeg for the MP3 and the videos (on PATH, or its full path in the FFMPEG variable).   node scripts/make-fixtures.mjs
import { execFileSync } from 'node:child_process';
import { randomFillSync } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, statSync, writeFileSync, copyFileSync } from 'node:fs';
import path from 'node:path';

const DIR = path.resolve('e2e/fixtures');
mkdirSync(DIR, { recursive: true });
const p = (f) => path.join(DIR, f);
const ff = (...args) => execFileSync(process.env.FFMPEG || 'ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' });

/** A 16-bit mono WAV: a kick on every beat and a quiet bass note, so the tempo is known exactly. */
function beatWav(file, bpm, seconds) {
  const rate = 44100, n = rate * seconds, pcm = Buffer.alloc(n * 2), step = (60 / bpm) * rate;
  for (let i = 0; i < n; i++) {
    const t = (i % step) / rate;
    const kick = Math.exp(-t * 28) * Math.sin(2 * Math.PI * (55 + 90 * Math.exp(-t * 40)) * t);
    const hat = (Math.floor(i / (step / 2)) % 2 ? 0.12 : 0) * Math.exp(-((i % (step / 2)) / rate) * 90) * (Math.random() * 2 - 1);
    const bass = 0.12 * Math.sin(2 * Math.PI * 87.3 * (i / rate)) * (0.6 + 0.4 * Math.sin(i / rate));
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, kick * 0.8 + hat + bass)) * 32000), i * 2);
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  writeFileSync(file, Buffer.concat([h, pcm]));
}

if (!existsSync(p('midnight_sax-120bpm FINAL.wav'))) beatWav(p('midnight_sax-120bpm FINAL.wav'), 120, 24);
if (!existsSync(p('red-room_92.wav'))) beatWav(p('red-room_92.wav'), 92, 20);
if (!existsSync(p('velvet_tagged.mp3'))) ff('-i', p('red-room_92.wav'), '-b:a', '128k', p('velvet_tagged.mp3'));
const video = (name, size) => { if (!existsSync(p(name))) ff('-f', 'lavfi', '-i', `testsrc=s=${size}:r=24:d=3`, '-f', 'lavfi', '-i', 'sine=f=220:d=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-c:a', 'aac', '-strict', '-2', '-shortest', '-movflags', '+faststart', p(name)); };
video('visual_16x9.mp4', '1280x720');
video('visual_16x9_v2.mp4', '1920x1080');
video('visual_9x16.mp4', '720x1280');
video('square_clip.mp4', '720x720');
if (!existsSync(p('cover.png'))) ff('-f', 'lavfi', '-i', 'testsrc=s=800x800:d=1', '-frames:v', '1', p('cover.png'));

// A real, playable 9:16 MP4 of about 300 MB: the small video followed by one MP4 "free" box of random bytes.
const BIG = p('big_visual_9x16.mp4'), SIZE = 300 * 1024 * 1024;
if (!existsSync(BIG) || statSync(BIG).size < SIZE) {
  copyFileSync(p('visual_9x16.mp4'), BIG);
  const pad = SIZE - statSync(BIG).size;
  const head = Buffer.alloc(8); head.writeUInt32BE(pad, 0); head.write('free', 4);
  appendFileSync(BIG, head);
  const chunk = Buffer.alloc(8 * 1024 * 1024);
  for (let left = pad - 8; left > 0; left -= chunk.length) { randomFillSync(chunk); appendFileSync(BIG, left >= chunk.length ? chunk : chunk.subarray(0, left)); }
}
console.log('fixtures ready in', DIR);
