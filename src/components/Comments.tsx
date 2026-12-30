import { Clock, Send } from 'lucide-react';
import { useState } from 'react';
import { NAMES } from '../../shared/brand';
import type { Comment } from '../../shared/types';
import { act, useAppState } from '../lib/store';
import { ago, cls, fmtDur, parseTimecode, uuid } from '../lib/util';
import { Avatar } from './ui';

/**
 * A thread on a beat, idea, release or task. On a beat, a comment can carry a second of the
 * audio ("0:42 the drop"): tap the stamp and the player jumps there.
 */
export default function Comments({ type, id, getTime, onSeek }: { type: Comment['target_type']; id: string; getTime?: () => number; onSeek?: (s: number) => void }) {
  const st = useAppState();
  const [body, setBody] = useState('');
  const [stamp, setStamp] = useState<number | null>(null);
  const list = st.comments.filter((c) => c.target_type === type && c.target_id === id).sort((a, b) => a.created_at - b.created_at);

  const send = async () => {
    let text = body.trim(); let at = stamp;
    if (!text) return;
    // "0:42 the drop" typed by hand also becomes a stamp
    const m = /^(\d{1,2}:\d{2}(?::\d{2})?)\s+(.+)$/s.exec(text);
    if (at == null && m && onSeek) { const t = parseTimecode(m[1]); if (t != null) { at = t; text = m[2]; } }
    setBody(''); setStamp(null);
    const c: Comment = { id: uuid(), target_type: type, target_id: id, parent_id: null, body: text, at_seconds: at, file_id: null, created_by: st.me, created_at: Date.now(), deleted_at: null };
    await act('comment.create', { id: c.id, target_type: type, target_id: id, body: text, at_seconds: at }, (s) => ({ ...s, comments: [...s.comments, c] }));
  };

  return (
    <div className="stack" data-testid="comments">
      {list.map((c) => (
        <div className="comment" key={c.id} data-testid="comment">
          <Avatar who={c.created_by} me={c.created_by === st.me} small />
          <div className="bubble">
            <div className="row between" style={{ marginBottom: 4 }}><span className="small" style={{ fontWeight: 600 }}>{NAMES[c.created_by]}</span><span className="tiny muted">{ago(c.created_at)}</span></div>
            <p>
              {c.at_seconds != null && (onSeek
                ? <button className="stamp" onClick={() => onSeek(c.at_seconds!)} aria-label={`Jump to ${fmtDur(c.at_seconds)}`} data-testid="stamp">{fmtDur(c.at_seconds)}</button>
                : <span className="stamp">{fmtDur(c.at_seconds)}</span>)}
              {c.body}
            </p>
          </div>
        </div>
      ))}
      {!list.length && <p className="muted small">No comments yet.</p>}
      <div className="composer">
        <label className="grow"><span className="sr">Write a comment</span>
          <textarea className="textarea" style={{ minHeight: 44 }} rows={1} value={body} placeholder={onSeek ? 'Write a comment. Start with 0:42 to pin it to that second.' : 'Write a comment'} onChange={(e) => setBody(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send(); }} data-testid="comment-input" />
        </label>
        {getTime && (
          <button className={cls('icon-btn', stamp != null && 'on')} onClick={() => setStamp(stamp == null ? Math.floor(getTime()) : null)} aria-pressed={stamp != null} aria-label={stamp == null ? 'Pin this comment to the current second of the player' : `Pinned at ${fmtDur(stamp)}. Remove the pin`} title="Pin to the current second" data-testid="stamp-toggle"><Clock /></button>
        )}
        <button className="btn" onClick={send} disabled={!body.trim()} data-testid="comment-send"><Send />Send</button>
      </div>
      {stamp != null && <span className="tiny hot mono">Pinned at {fmtDur(stamp)}</span>}
    </div>
  );
}
