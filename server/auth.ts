import type { Role } from '../shared/types';

export const TOKEN_TTL_MS = 30 * 24 * 3600 * 1000; // 30 days

const enc = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

export async function hmac(secret: string, data: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}
export const hmacHex = async (secret: string, data: string) => [...await hmac(secret, data)].map((b) => b.toString(16).padStart(2, '0')).join('');

export function safeEqual(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
/** Constant-time string comparison (length differences do not short-circuit). */
export function safeEqualStr(a: string, b: string) {
  if (!a || !b) return false;
  const A = enc.encode(a), B = enc.encode(b);
  let d = A.length ^ B.length;
  for (let i = 0; i < Math.max(A.length, B.length); i++) d |= (A[i] ?? 0) ^ (B[i] ?? 0);
  return d === 0;
}

export interface TokenPayload { role: Role; iat: number; exp: number }

export async function signToken(role: Role, secret: string, now = Date.now(), ttl = TOKEN_TTL_MS): Promise<{ token: string; exp: number }> {
  if (!secret) throw new Error('AUTH_SECRET missing');
  const payload: TokenPayload = { role, iat: now, exp: now + ttl };
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const sig = b64url(await hmac(secret, body));
  return { token: `${body}.${sig}`, exp: payload.exp };
}

export type VerifyResult = { ok: true; role: Role; exp: number } | { ok: false; reason: 'missing' | 'invalid' | 'expired' };

export async function verifyToken(token: string | null | undefined, secret: string, now = Date.now()): Promise<VerifyResult> {
  if (!token) return { ok: false, reason: 'missing' };
  const parts = token.split('.');
  if (parts.length !== 2) return { ok: false, reason: 'invalid' };
  const [body, sig] = parts;
  let given: Uint8Array;
  try { given = fromB64url(sig); } catch { return { ok: false, reason: 'invalid' }; }
  const expected = await hmac(secret, body);
  if (!safeEqual(given, expected)) return { ok: false, reason: 'invalid' };
  let p: TokenPayload;
  try { p = JSON.parse(new TextDecoder().decode(fromB64url(body))); } catch { return { ok: false, reason: 'invalid' }; }
  if (p.role !== 'fred' && p.role !== 'azaiah') return { ok: false, reason: 'invalid' };
  if (typeof p.exp !== 'number' || p.exp <= now) return { ok: false, reason: 'expired' };
  return { ok: true, role: p.role, exp: p.exp };
}

/** Constant-time PIN check. Both PINs are always compared. Returns whose PIN it is, if any. */
export function roleForPin(pin: string, fredPin: string, azaiahPin: string): Role | null {
  const f = safeEqualStr(pin, fredPin);
  const a = safeEqualStr(pin, azaiahPin);
  if (f && a) return null; // the two PINs must differ
  return f ? 'fred' : a ? 'azaiah' : null;
}
