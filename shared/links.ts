/** Link URL rules. A link renders as an anchor only when this says it is a plain http(s) URL (or a mailto address). */

export type UrlCheck = { ok: true; url: string } | { ok: false; error: string };

export function normalizeUrl(input: string): UrlCheck {
  let s = String(input ?? '').trim();
  if (!s) return { ok: false, error: 'Add a link.' };
  if (s.length > 2000) return { ok: false, error: 'That link is too long.' };
  if (/[\s<>"'`]/.test(s)) return { ok: false, error: 'A link cannot contain spaces or quotes.' };
  // a bare email address becomes a mailto link (the picker offers "Email")
  if (/^(mailto:)?[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/i.test(s)) return { ok: true, url: 'mailto:' + s.replace(/^mailto:/i, '') };
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^https?:\/\//i.test(s)) return { ok: false, error: 'Only web links (http or https) can be saved.' };
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s.replace(/^\/+/, '');
  let u: URL;
  try { u = new URL(s); } catch { return { ok: false, error: 'That does not look like a link.' }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, error: 'Only web links (http or https) can be saved.' };
  if (u.username || u.password) return { ok: false, error: 'Remove the user name or password from the link.' };
  if (!u.hostname.includes('.') || /^\.|\.$|\.\./.test(u.hostname)) return { ok: false, error: 'That does not look like a link.' };
  return { ok: true, url: u.toString() };
}

export const isSafeHref = (url: unknown): url is string => {
  if (typeof url !== 'string') return false;
  try { const u = new URL(url); return u.protocol === 'http:' || u.protocol === 'https:' || (u.protocol === 'mailto:' && /^mailto:[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+$/.test(url)); } catch { return false; }
};

export function cleanHandle(h: string): string {
  const s = String(h ?? '').trim().replace(/\s+/g, '');
  if (!s) return '';
  return s.startsWith('@') ? s.slice(0, 80) : ('@' + s).slice(0, 80);
}

export function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

/** A clean text block of the label links for bios and video descriptions. */
export function linksAsText(links: { platform: string; label: string; url: string }[]): string {
  return links.map((l) => `${l.label || l.platform || hostOf(l.url)}: ${l.url}`).join('\n');
}
