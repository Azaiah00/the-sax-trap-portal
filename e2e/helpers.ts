import { expect, type Browser, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { E2E } from '../playwright.config';
import type { State } from '../shared/types';

export const FIX = path.resolve('e2e/fixtures');
export const SHOTS = path.resolve('e2e/screenshots');
export const fx = (name: string) => path.join(FIX, name);
export const PINS = { fred: E2E.FRED_PIN, azaiah: E2E.AZAIAH_PIN };

/** Collect console errors and page errors; call check() at the end of a test. */
export function watchConsole(page: Page, ignore: RegExp[] = []) {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error' && !ignore.some((r) => r.test(m.text()))) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  return { errors, check: () => expect(errors, errors.join('\n')).toEqual([]) };
}

export async function enterPin(page: Page, pin: string) {
  for (const d of pin) await page.getByTestId(`key-${d}`).click();
  await page.getByTestId('key-go').click();
}
export async function login(page: Page, who: 'fred' | 'azaiah') {
  await page.goto('/');
  await enterPin(page, PINS[who]);
  await expect(page.locator('.topbar')).toBeVisible();
}
export async function as(browser: Browser, who: 'fred' | 'azaiah', viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  const con = watchConsole(page);
  await login(page, who);
  return { ctx, page, con };
}

export async function noOverflow(page: Page) {
  const r = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth, w: window.innerWidth,
    wide: [...document.querySelectorAll('#root *')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.right > window.innerWidth + 1 && getComputedStyle(e).position !== 'fixed' && !e.closest('.tabs, .shelf, .scrim, .sr, .stat-table'); }).slice(0, 6).map((e) => `${e.tagName}.${(e as HTMLElement).className}`),
  }));
  expect(r.sw, `horizontal overflow: ${r.wide.join(', ')}`).toBeLessThanOrEqual(r.w);
  expect(r.wide, 'elements past the right edge').toEqual([]);
}

export async function waitUploads(page: Page, timeout = 120_000) {
  await expect(page.getByTestId('upload-tray')).toContainText('Uploads finished', { timeout });
  await page.getByRole('button', { name: 'Clear finished' }).click();
  await expect(page.getByTestId('upload-tray')).toHaveCount(0);
}

/** Call the API as the signed-in page. */
export async function apiGet<T = any>(page: Page, p: string): Promise<T> {
  return page.evaluate(async (p) => { const r = await fetch('/api' + p, { headers: { authorization: 'Bearer ' + localStorage.getItem('stp.token') } }); return r.json(); }, p);
}
export const getState = (page: Page) => apiGet<State>(page, '/state');

export function sha256File(file: string): Promise<string> {
  return new Promise((resolve, reject) => { const h = createHash('sha256'); createReadStream(file).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject); });
}
export async function sha256Url(url: string): Promise<{ hash: string; bytes: number }> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error('download failed: ' + res.status);
  const h = createHash('sha256'); let bytes = 0;
  for await (const chunk of res.body as any) { h.update(chunk); bytes += chunk.length; }
  return { hash: h.digest('hex'), bytes };
}
/** Accept the open confirm or prompt dialog. */
export const ok = (page: Page) => page.getByTestId('dialog-ok').click();
/** Clipboard text with Windows line endings normalised. */
export const clip = async (page: Page) => (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n');
