import { Download } from 'lucide-react';
import { COLORS, CONTENT_RULES } from '../../shared/brand';
import { PageHead, SectionTitle } from '../components/ui';
import { useAppState } from '../lib/store';
import { toast } from '../lib/toast';
import { cls, copyText, fmtBytes } from '../lib/util';

const LOGOS = [
  { file: 'sax-trap-logo-transparent.png', img: '/brand/logo.webp', title: 'Full logo, transparent', use: 'PNG. For covers and anything on black.' },
  { file: 'sax-trap-logo-black.jpg', img: '/brand/logo.webp', title: 'Full logo on black', use: 'JPG. The master file.' },
  { file: 'sax-trap-wordmark-transparent.png', img: '/brand/wordmark.webp', title: 'Wordmark, transparent', use: 'PNG. For watermarks and video end cards.' },
  { file: 'the-sax-trap-vol-1-cover.jpg', img: '/brand/vol-1-cover.webp', title: 'Vol. 1 cover', use: 'JPG. Reference for cover art.' },
];

/** The Brand kit is the second of the two places the full logo appears. */
export default function Brand() {
  const st = useAppState();
  const { bytes, warnBytes } = st.storage;
  const frac = warnBytes ? Math.min(1, bytes / warnBytes) : 0;
  const warn = bytes >= warnBytes * 0.85;
  return (
    <div className="stack lg">
      <PageHead title="Brand kit" sub="The logo files, the colours, the type and the look. Everything a visual or a cover should be built from." />
      <section>
        <SectionTitle title="Storage used by The Sax Trap" />
        <div className="card pad stack" data-testid="storage">
          <div className="row between"><span className="display" style={{ fontSize: 30 }} data-testid="storage-used">{fmtBytes(bytes)}</span><span className="data">of a <b>{fmtBytes(warnBytes)}</b> soft limit</span></div>
          <div className={cls('meter', warn && 'warn')} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(frac * 100)} aria-label="Storage used"><i style={{ width: `${Math.max(frac * 100, bytes ? 1 : 0)}%` }} /></div>
          <p className="small muted">{warn ? 'Getting full. Empty Trash and delete old versions of visuals you no longer need.' : 'Our storage is shared with our other apps. Old versions of visuals and anything in Trash still count until deleted for good.'}</p>
        </div>
      </section>
      <section>
        <SectionTitle title="Logo files" />
        <div className="grid" style={{ ['--min' as any]: '250px' }}>
          {LOGOS.map((l) => (
            <div className="card pad stack" key={l.file}>
              <div className="brand-logo"><img src={l.img} alt={l.title} loading="lazy" /></div>
              <div><div style={{ fontWeight: 600 }}>{l.title}</div><div className="tiny muted">{l.use}</div></div>
              <a className="btn small ghost block" href={`/brand/files/${l.file}`} download={l.file} data-testid="logo-download"><Download />Download</a>
            </div>
          ))}
        </div>
      </section>
      <section>
        <SectionTitle title="Colours" />
        <div className="grid" style={{ ['--min' as any]: '150px' }}>
          {COLORS.map((c) => (
            <button key={c.hex} className="card lift swatch" onClick={async () => { if (await copyText(c.hex)) toast(`${c.hex} copied`, 'success'); }} aria-label={`Copy ${c.token}, ${c.hex}`} data-testid="swatch">
              <i style={{ background: c.hex }} />
              <span style={{ fontWeight: 600 }}>{c.token}</span>
              <span className="data"><b>{c.hex}</b></span>
              <span className="tiny muted">{c.use}</span>
            </button>
          ))}
        </div>
        <p className="tiny muted" style={{ marginTop: 10 }}>One red only. Tap a colour to copy its hex.</p>
      </section>
      <section>
        <SectionTitle title="Type" />
        <div className="two">
          <div className="card pad stack"><span className="label">Display: Anton</span><span className="display outline" style={{ fontSize: 46 }}>The Sax Trap</span><span className="display" style={{ fontSize: 24 }}>Solid for small sizes</span><p className="small muted">Tall, tight capitals with wide tracking, outlined in white like the logo lettering. Headings only. The logo itself is always the real file.</p></div>
          <div className="card pad stack"><span className="label">Text: Inter. Data: JetBrains Mono</span><p style={{ fontSize: 17 }}>Clear, calm text for everything you read.</p><p className="mono" style={{ fontSize: 15 }}>140 BPM / F minor / 3:12 / 48.2 MB</p><p className="small muted">Numbers for BPM, key, time and size are set in the mono face.</p></div>
        </div>
      </section>
      <section>
        <SectionTitle title="The look" />
        <div className="grid" style={{ ['--min' as any]: '280px' }}>
          {[1, 2, 3, 4].map((i) => <a key={i} className="thumb" style={{ ['--ar' as any]: '16 / 9' }} href={`/brand/look-${i}.webp`} target="_blank" rel="noopener noreferrer" aria-label={`Open look reference ${i}`}><img src={`/brand/look-${i}.webp`} alt={`Look reference ${i}: red neon line art on black`} loading="lazy" style={{ objectFit: 'cover' }} /></a>)}
        </div>
        <p className="small muted" style={{ marginTop: 10 }}>Black room, one red, thin glowing line. A soft bloom low in the frame and fine grain.</p>
      </section>
      <section>
        <SectionTitle title="Content rules" />
        <ol className="card pad stack sm" style={{ margin: 0, paddingLeft: 36 }}>{CONTENT_RULES.map((r) => <li key={r}>{r}</li>)}</ol>
      </section>
    </div>
  );
}
