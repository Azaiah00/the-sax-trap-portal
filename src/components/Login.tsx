import { ArrowRight, Delete, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError, auth, login } from '../lib/api';
import { cls } from '../lib/util';
import { Neon } from './ui';

const MAX = 12;

/** The login screen is one of the two places the full logo appears. */
export default function Login() {
  const [pin, setPin] = useState('');
  const [msg, setMsg] = useState(auth.expiredMessage);
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false);

  const submit = async (p = pin) => {
    if (busy || p.length < 4) return;
    setBusy(true); setMsg('');
    try { await login(p); } catch (e: any) {
      setPin('');
      setMsg(e instanceof ApiError ? e.message : 'Could not sign in.');
      setShake(true); setTimeout(() => setShake(false), 450);
    } finally { setBusy(false); }
  };
  const press = (d: string) => { setMsg(''); setPin((p) => (p.length < MAX ? p + d : p)); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') setPin((p) => p.slice(0, -1));
      else if (e.key === 'Enter') submit();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const dots = Math.max(4, Math.min(MAX, pin.length));
  return (
    <main className="login">
      <div className="login-card">
        <div className="login-logo"><img src="/brand/logo.webp" alt="The Sax Trap" width={900} height={930} /></div>
        <Neon />
        <h1 className="sr">The Sax Trap Portal</h1>
        <p className="label" id="pin-label">Enter your PIN</p>
        <div className={cls('pin-dots', shake && 'shake')} role="img" aria-label={`${pin.length} digits entered`} data-testid="pin-dots">
          {Array.from({ length: dots }, (_, i) => <i key={i} className={cls(i < pin.length && 'on')} />)}
        </div>
        <p className="login-msg" role="alert" data-testid="login-msg">{msg}</p>
        <div className="keypad" role="group" aria-labelledby="pin-label">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} className="key" onClick={() => press(d)} disabled={busy} data-testid={`key-${d}`}>{d}</button>)}
          <button className="key fn" onClick={() => setPin((p) => p.slice(0, -1))} disabled={busy || !pin} aria-label="Delete the last digit"><Delete /></button>
          <button className="key" onClick={() => press('0')} disabled={busy} data-testid="key-0">0</button>
          <button className="key fn go" onClick={() => submit()} disabled={busy || pin.length < 4} aria-label="Sign in" data-testid="key-go">{busy ? <Loader2 className="spin" /> : <ArrowRight />}</button>
        </div>
        <p className="tiny muted">Private. Two keys only.</p>
      </div>
    </main>
  );
}
