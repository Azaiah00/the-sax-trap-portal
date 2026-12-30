import type { Role } from '../../shared/types';

const TOKEN_KEY = 'stp.token';
const ROLE_KEY = 'stp.role';

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public data?: any) { super(message); }
  /** Worth retrying with the same op id: no answer, or the server failed. */
  get isNetwork() { return this.status === 0 || this.status >= 500 || this.status === 408 || this.status === 429; }
}

type Listener = () => void;
const authListeners = new Set<Listener>();
export const onAuthChange = (l: Listener) => { authListeners.add(l); return () => { authListeners.delete(l); }; };

export const auth = {
  get token() { return localStorage.getItem(TOKEN_KEY); },
  get role(): Role | null { return (localStorage.getItem(ROLE_KEY) as Role) || null; },
  expiredMessage: '' as string,
  set(token: string, role: Role) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(ROLE_KEY, role);
    auth.expiredMessage = '';
    authListeners.forEach((l) => l());
  },
  clear(msg = '') {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(ROLE_KEY);
    auth.expiredMessage = msg;
    authListeners.forEach((l) => l());
  },
};

export async function api<T = any>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const t = auth.token;
  if (t) headers.set('authorization', `Bearer ${t}`);
  let body = init.body;
  if (init.json !== undefined) { headers.set('content-type', 'application/json'); body = JSON.stringify(init.json); }
  let res: Response;
  try {
    res = await fetch('/api' + path, { ...init, headers, body, cache: 'no-store' });
  } catch {
    throw new ApiError(0, navigator.onLine ? 'Cannot reach the portal right now.' : 'You are offline.');
  }
  let data: any = null;
  try { data = await res.json(); } catch { /* not json */ }
  if (!res.ok) {
    if (res.status === 401 && path !== '/auth') auth.clear(data?.error || 'Please enter your PIN again.');
    throw new ApiError(res.status, data?.error || `Request failed (${res.status})`, data?.code, data);
  }
  return data as T;
}

export async function login(pin: string) {
  const r = await api<{ token: string; role: Role }>('/auth', { method: 'POST', json: { pin } });
  auth.set(r.token, r.role);
  return r.role;
}
