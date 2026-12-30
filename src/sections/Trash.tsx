import { RotateCcw, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { TrashItem } from '../../shared/types';
import { useSeen } from '../components/Shell';
import { confirmDialog, Empty, PageHead, Pill } from '../components/ui';
import { api } from '../lib/api';
import { act } from '../lib/store';
import { toast } from '../lib/toast';
import { ago, fmtBytes } from '../lib/util';

const KEEP_DAYS = 30;

export default function Trash() {
  useSeen('trash');
  const [items, setItems] = useState<TrashItem[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api<{ items: TrashItem[] }>('/trash').then((r) => { setItems(r.items); setError(''); }).catch((e) => setError(e?.message || 'Could not load Trash.')), []);
  useEffect(() => { load(); }, [load]);

  const restore = async (t: TrashItem) => { if (await act('trash.restore', { kind: t.kind, id: t.id })) toast(`${t.title} restored`, 'success'); load(); };
  const purge = async (t: TrashItem) => {
    if (!(await confirmDialog({ title: 'Delete forever?', body: `${t.title}${t.kind === 'beat' ? ' and all of its files are' : ' is'} removed from storage. This cannot be undone.`, yes: 'Delete forever', danger: true }))) return;
    await act('trash.purge', { kind: t.kind, id: t.id }); load();
  };
  const empty = async () => {
    if (!(await confirmDialog({ title: 'Empty Trash?', body: `${items!.length} item${items!.length === 1 ? '' : 's'} and their files are deleted for good. This cannot be undone.`, yes: 'Empty Trash', danger: true }))) return;
    await act('trash.empty'); load();
  };
  return (
    <>
      <PageHead title="Trash" sub={`Deleted things wait here for ${KEEP_DAYS} days. After that they are removed for good, files included, which frees the storage.`}>
        {items && items.length > 0 && <button className="btn danger" onClick={empty} data-testid="empty-trash"><Trash2 />Empty Trash</button>}
      </PageHead>
      {error && <p className="hot" role="alert">{error}</p>}
      {items && !items.length && <Empty title="Trash is empty">Anything you delete can be brought back from here for {KEEP_DAYS} days.</Empty>}
      {!items && !error && <div className="skeleton" style={{ height: 160 }} />}
      <div className="stack sm" data-testid="trash-list">
        {items?.map((t) => {
          const left = Math.max(0, KEEP_DAYS - Math.floor((Date.now() - t.deleted_at) / 86400000));
          return (
            <div className="card beat-row" key={t.kind + t.id} data-testid="trash-row" data-kind={t.kind}>
              <Pill>{t.kind}</Pill>
              <div className="grow"><div className="beat-title ellipsis">{t.title}</div><div className="tiny muted ellipsis">{[t.detail, t.size_bytes ? fmtBytes(t.size_bytes) : '', `deleted ${ago(t.deleted_at)}`, `${left} day${left === 1 ? '' : 's'} left`].filter(Boolean).join(' / ')}</div></div>
              <button className="btn small ghost" onClick={() => restore(t)} data-testid="restore"><RotateCcw />Restore</button>
              <button className="icon-btn small" onClick={() => purge(t)} aria-label={`Delete ${t.title} forever`} title="Delete forever" data-testid="purge"><Trash2 /></button>
            </div>
          );
        })}
      </div>
    </>
  );
}
