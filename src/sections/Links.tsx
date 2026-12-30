import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Plus } from 'lucide-react';
import { useState } from 'react';
import { LINK_CATEGORIES } from '../../shared/brand';
import { linksAsText } from '../../shared/links';
import type { Link } from '../../shared/types';
import { LinkForm, LinkRow } from '../components/BeatBits';
import { useSeen } from '../components/Shell';
import { CopyBtn, Empty, PageHead, SectionTitle } from '../components/ui';
import { act, useAppState } from '../lib/store';

function Sortable({ link }: { link: Link }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: link.id });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition, opacity: isDragging ? 0.6 : 1, position: 'relative', zIndex: isDragging ? 2 : 0, background: 'var(--ink-2)' }}>
      <LinkRow link={link} grip={<button className="grip" {...attributes} {...listeners} aria-label={`Reorder ${link.label || link.platform || 'link'}`}><GripVertical /></button>} />
    </div>
  );
}

export default function Links() {
  const st = useAppState();
  useSeen('links');
  const [add, setAdd] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const links = st.links.filter((l) => l.scope === 'label').sort((a, b) => a.sort - b.sort || a.created_at - b.created_at);
  const groups = LINK_CATEGORIES.map((c) => ({ ...c, list: links.filter((l) => l.category === c.id) })).filter((g) => g.list.length);

  const onDragEnd = (catId: string) => (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const ordered = groups.map((g) => {
      if (g.id !== catId) return g.list;
      const from = g.list.findIndex((l) => l.id === e.active.id), to = g.list.findIndex((l) => l.id === e.over!.id);
      return from < 0 || to < 0 ? g.list : arrayMove(g.list, from, to);
    }).flat();
    const pos = new Map(ordered.map((l, i) => [l.id, i]));
    act('link.reorder', { ids: ordered.map((l) => l.id) }, (s) => ({ ...s, links: s.links.map((l) => (pos.has(l.id) ? { ...l, sort: pos.get(l.id)! } : l)) }));
  };

  return (
    <>
      <PageHead title="Links" sub="Every link attached to The Sax Trap, in one place. Copy one, or copy them all as a clean block for a bio or a video description.">
        {links.length > 0 && <CopyBtn text={linksAsText(links)} label="Copy all" what="All links" small={false} />}
        <button className="btn" onClick={() => setAdd(true)} data-testid="add-link"><Plus />Add link</button>
      </PageHead>
      {!links.length && <Empty title="No links yet" action={<button className="btn" onClick={() => setAdd(true)} data-testid="add-first-link"><Plus />Add the first link</button>}>Instagram, YouTube, the beat store, the distributor login page. Add each one once and it is a tap away for both of you.</Empty>}
      <div className="stack lg">
        {groups.map((g) => (
          <section key={g.id} data-testid={`links-${g.id}`}>
            <SectionTitle title={g.label}><span className="data"><b>{g.list.length}</b></span></SectionTitle>
            <div className="card" style={{ overflow: 'hidden' }}>
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd(g.id)}>
                <SortableContext items={g.list.map((l) => l.id)} strategy={verticalListSortingStrategy}>
                  {g.list.map((l) => <Sortable key={l.id} link={l} />)}
                </SortableContext>
              </DndContext>
            </div>
          </section>
        ))}
      </div>
      {links.length > 0 && <p className="tiny muted" style={{ marginTop: 18 }}>Notes are for reminders. Never keep a password in a link note.</p>}
      {add && <LinkForm onClose={() => setAdd(false)} />}
    </>
  );
}
