import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { NAMES } from '../../shared/brand';
import type { Activity, Section } from '../../shared/types';
import { NAV } from '../components/nav';
import { useSeen } from '../components/Shell';
import { Avatar, Empty, PageHead } from '../components/ui';
import { useAppState } from '../lib/store';
import { cls, prettyWhen } from '../lib/util';

const TYPES: { id: Activity['type']; label: string }[] = [
  { id: 'upload', label: 'Uploads' }, { id: 'create', label: 'Added' }, { id: 'update', label: 'Changes' }, { id: 'status', label: 'Status moves' }, { id: 'claim', label: 'Claims' },
  { id: 'comment', label: 'Comments' }, { id: 'post', label: 'Posted' }, { id: 'delete', label: 'Deleted' }, { id: 'restore', label: 'Restored' },
];
const SECTIONS = NAV.filter((n) => ['beats', 'post', 'links', 'tracker', 'releases', 'ideas', 'brand', 'trash'].includes(n.id));

function target(a: Activity): string | null {
  const beat = (a.meta as any)?.beat_id || (a.meta as any)?.owner_id || (a.ref_type === 'beat' ? a.ref_id : null);
  if (a.type === 'delete') return a.section === 'trash' ? null : '/trash';
  if (beat) return `/beats/${beat}`;
  if (a.ref_type === 'release' && a.ref_id) return `/releases/${a.ref_id}`;
  if (a.ref_type === 'idea' && a.ref_id) return `/ideas#${a.ref_id}`;
  const n = NAV.find((x) => x.id === a.section);
  return n ? n.to : null;
}

export default function ActivityPage() {
  const st = useAppState(); const nav = useNavigate();
  const seenAll = useSeen('activity');
  const [who, setWho] = useState('');
  const [section, setSection] = useState('');
  const [type, setType] = useState('');
  // the divider uses the section's own "last seen" when one section is picked
  const [seenAt] = useState(() => ({ ...st.seen }));
  const since = section ? seenAt[section] || 0 : seenAll;
  const list = useMemo(() => st.activity.filter((a) => (!who || a.by === who) && (!section || a.section === section) && (!type || a.type === type)), [st.activity, who, section, type]);
  const firstOld = list.findIndex((a) => a.at <= since);
  const newCount = list.filter((a) => a.at > since && a.by !== st.me).length;
  return (
    <>
      <PageHead title="Activity" sub="Everything that happened, newest first." />
      <div className="filters">
        <label><span className="sr">Person</span><select className="select sm" value={who} onChange={(e) => setWho(e.target.value)} data-testid="act-who"><option value="">Both</option><option value="fred">Fred</option><option value="azaiah">Azaiah</option></select></label>
        <label><span className="sr">Section</span><select className="select sm" value={section} onChange={(e) => setSection(e.target.value)} data-testid="act-section"><option value="">Every section</option>{SECTIONS.map((s) => <option key={s.id} value={s.id as Section}>{s.label}</option>)}</select></label>
        <label><span className="sr">Type</span><select className="select sm" value={type} onChange={(e) => setType(e.target.value)} data-testid="act-type"><option value="">Every type</option>{TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
      </div>
      {!list.length ? <Empty title="Nothing yet">{st.activity.length ? 'Nothing matches these filters.' : 'Every upload, change and post is logged here under the right name.'}</Empty> : (
        <div className="card pad" data-testid="activity-list">
          {list.map((a, i) => {
            const to = target(a);
            return (
              <div key={a.id}>
                {i === firstOld && i > 0 && newCount > 0 && <div className="divider-new" data-testid="new-divider">New since you were last here</div>}
                <div className={cls('act')} data-testid="activity-row">
                  <Avatar who={a.by} me={a.by === st.me} small />
                  <p className="grow"><b>{NAMES[a.by]}</b> {to ? <button onClick={() => nav(to)} style={{ background: 'none', border: 0, padding: 0, textAlign: 'left', color: 'inherit' }}>{a.text}</button> : a.text}</p>
                  <span className="tiny muted" style={{ whiteSpace: 'nowrap' }}>{prettyWhen(a.at)}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {st.activity.length >= 500 && <p className="tiny muted" style={{ marginTop: 10 }}>Showing the latest 500 entries.</p>}
    </>
  );
}
