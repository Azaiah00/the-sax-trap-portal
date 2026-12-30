/**
 * Every section at 375, 768, 1280 and 1920 wide: no horizontal scroll, no console errors, no emoji,
 * red scrollbars, labels centred in every button and pill, and a screenshot of each in e2e/screenshots.
 * Runs after 1-flows, so the portal holds what that story left behind.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { getState, login, noOverflow, SHOTS, watchConsole } from './helpers';

const WIDTHS = [375, 768, 1280, 1920];
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{1F1E6}-\u{1F1FF}]/u;

async function checks(page: Page, name: string) {
  await noOverflow(page);
  const r = await page.evaluate(() => {
    const vis = (e: Element) => (e as HTMLElement).offsetParent !== null;
    const bad: string[] = [];
    for (const e of document.querySelectorAll('.btn, .pill, .chip, .key, .step, .seg button, .tabs button, .nav-badge, .icon-btn, .avatar, .stamp, .tabbar a, .tabbar button')) {
      if (!vis(e)) continue;
      const c = getComputedStyle(e);
      const centred = (c.display.includes('flex') && c.justifyContent === 'center' && c.alignItems === 'center') || (c.display.includes('grid') && (c.placeItems.startsWith('center') || (c.justifyItems === 'center' && c.alignItems === 'center')));
      if (!centred) bad.push(`${e.tagName}.${(e as HTMLElement).className}: ${c.display} ${c.justifyContent} ${c.alignItems}`);
    }
    // measure where the label really sits inside a sample of buttons and pills
    const off: string[] = [];
    for (const e of [...document.querySelectorAll('.btn, .pill, .chip')].filter(vis).slice(0, 60)) {
      const range = document.createRange(); range.selectNodeContents(e);
      const t = range.getBoundingClientRect(), b = e.getBoundingClientRect();
      if (!t.width) continue;
      const dx = Math.abs((t.left + t.right) / 2 - (b.left + b.right) / 2), dy = Math.abs((t.top + t.bottom) / 2 - (b.top + b.bottom) / 2);
      if (dx > 1.5 || dy > 2.5) off.push(`${(e as HTMLElement).innerText.trim()} (${e.className}) dx=${dx.toFixed(1)} dy=${dy.toFixed(1)}`);
    }
    return { bad: [...new Set(bad)], off, scrollbar: getComputedStyle(document.documentElement).scrollbarColor, text: document.body.innerText, imgs: [...document.images].filter((i) => i.complete && !i.naturalWidth).map((i) => i.src) };
  });
  expect(r.bad, `${name}: controls whose label is not centred by layout`).toEqual([]);
  expect(r.off, `${name}: labels measured off-centre`).toEqual([]);
  expect(r.scrollbar, `${name}: custom red scrollbar`).toBe('rgb(122, 20, 16) rgb(9, 9, 9)');
  expect(EMOJI.test(r.text), `${name}: emoji found`).toBe(false);
  expect(r.imgs, `${name}: broken images`).toEqual([]);
}

for (const width of WIDTHS) {
  test(`every screen at ${width}px`, async ({ browser }) => {
    const dir = path.join(SHOTS, String(width));
    mkdirSync(dir, { recursive: true });
    const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 812 : width < 1000 ? 1024 : 900 }, deviceScaleFactor: width < 700 ? 2 : 1, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    const con = watchConsole(page);
    const shot = async (name: string) => { await page.waitForTimeout(250); await checks(page, `${name}@${width}`); await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: true }); };

    await page.goto('/');
    await expect(page.getByTestId('key-1')).toBeVisible();
    await page.locator('.login-logo img').evaluate((i: HTMLImageElement) => i.decode());
    await shot('00-login');
    await login(page, 'fred');
    const s = await getState(page);
    const posted = s.beats.find((b) => b.status === 'posted')!;
    const making = s.beats.find((b) => b.status === 'in_visuals')!;
    const release = s.releases[0];

    const pages: [string, string, string][] = [
      ['01-home', '/', 'greeting'], ['02-beats', '/beats', 'beat-list'], ['03-beat-posted', `/beats/${posted.id}`, 'beat-page'], ['04-beat-in-visuals', `/beats/${making.id}`, 'beat-page'],
      ['05-queue', '/queue', 'queue-card'], ['06-post', '/post', 'filter-platform'], ['07-calendar', '/calendar', ''], ['08-links', '/links', 'link-row'],
      ['09-tracker-tasks', '/tracker', 'tasks-todo'], ['10-tracker-log', '/tracker?tab=log', 'work-log'], ['11-tracker-turnaround', '/tracker?tab=turnaround', 'turn-visuals'],
      ['12-releases', '/releases', 'release-card'], ['13-release', `/releases/${release.id}`, 'release-title-h'], ['14-ideas', '/ideas', 'idea'],
      ['15-brand', '/brand', 'storage'], ['16-activity', '/activity', 'activity-list'], ['17-trash', '/trash', ''],
    ];
    for (const [name, url, testid] of pages) {
      await page.goto(url);
      if (testid) await expect(page.getByTestId(testid).first()).toBeVisible();
      else await expect(page.locator('.page-head')).toBeVisible();
      // images below the fold load lazily: bring them in so the full-page screenshot is complete
      await page.evaluate(() => Promise.race([new Promise((r) => setTimeout(r, 6000)), Promise.all([...document.images].map((i) => { i.loading = 'eager'; return i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; }); }))]));
      await shot(name);
    }
    // navigation fits the width: rail on desktop, bottom bar on phones and small tablets
    if (width >= 900) { await expect(page.locator('.rail')).toBeVisible(); await expect(page.locator('.tabbar')).toBeHidden(); }
    else {
      await expect(page.locator('.rail')).toBeHidden();
      await expect(page.locator('.tabbar')).toBeVisible();
      await expect(page.locator('.tabbar > *')).toHaveText(['Home', 'Beats', 'Queue', 'Post', 'More']);
      await page.getByTestId('tab-more').click();
      await expect(page.getByRole('dialog', { name: 'More' })).toBeVisible();
      await shot('18-more');
      await page.keyboard.press('Escape');
    }
    // sheets
    await page.goto('/beats');
    await page.getByTestId('add-beat').click();
    await expect(page.getByTestId('add-drop')).toBeVisible();
    await shot('19-add-beat');
    await page.keyboard.press('Escape');
    await page.getByTestId('open-search').click();
    await page.getByTestId('search-input').fill('sax');
    await shot('20-search');
    await page.keyboard.press('Escape');
    await page.goto('/links');
    await page.getByTestId('add-link').click();
    await shot('21-add-link');
    await page.keyboard.press('Escape');
    await page.goto('/calendar');
    await page.getByRole('tab', { name: /History/ }).click();
    await page.getByRole('button', { name: 'Month', exact: true }).click();
    await expect(page.getByTestId('cal-grid')).toBeVisible();
    await shot('22-calendar-month-history');
    // touch targets on the phone
    if (width < 700) {
      const small = await page.evaluate(() => [...document.querySelectorAll('.tabbar a, .tabbar button, .topbar .btn, .topbar .search-btn')].map((e) => e.getBoundingClientRect()).filter((b) => b.height < 36).length);
      expect(small).toBe(0);
    }
    con.check();
    await ctx.close();
  });
}

test('keyboard: visible focus ring in the brand red, dialogs trap focus and close on Escape', async ({ page }) => {
  await login(page, 'fred');
  await page.goto('/links');
  await expect(page.getByTestId('link-row').first()).toBeVisible();
  await page.keyboard.press('Tab');
  const ring = await page.evaluate(() => { const c = getComputedStyle(document.activeElement!); return { style: c.outlineStyle, color: c.outlineColor, width: c.outlineWidth }; });
  expect(ring).toEqual({ style: 'solid', color: 'rgb(255, 74, 61)', width: '2px' });
  await page.getByTestId('add-link').focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 14; i++) { await page.keyboard.press('Tab'); expect(await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]'))).toBe(true); }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('add-link');
  // every form control has a name
  for (const url of ['/links', '/beats', '/post', '/tracker', '/activity']) {
    await page.goto(url);
    await expect(page.locator('.page-head')).toBeVisible();
    const unnamed = await page.evaluate(() => [...document.querySelectorAll('input:not([type=hidden]):not([type=file]), select, textarea, button')].filter((e) => (e as HTMLElement).offsetParent !== null).filter((e) => {
      const el = e as HTMLInputElement;
      return !(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.closest('label') || (el.id && document.querySelector(`label[for="${el.id}"]`)) || (el.tagName === 'BUTTON' && el.innerText.trim()) || el.title);
    }).map((e) => e.outerHTML.slice(0, 120)));
    expect(unnamed, `${url}: controls without a label`).toEqual([]);
  }
});

test('the app shell loads offline and says so', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const page = await ctx.newPage();
  await login(page, 'azaiah');
  // the service worker is registered and takes control
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect(page.getByTestId('greeting')).toBeVisible();
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await ctx.setOffline(true);
  await page.reload();
  await expect(page.getByAltText('The Sax Trap').first()).toBeVisible(); // the shell came from the cache
  await expect(page.getByText(/You are offline|Cannot reach the portal/).first()).toBeVisible();
  // the connection returns and the portal picks itself up
  await ctx.setOffline(false);
  await expect(page.getByTestId('greeting')).toBeVisible();
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({ short_name: 'Sax Trap', display: 'standalone', background_color: '#090909' });
  expect(manifest.icons.map((i: any) => i.sizes)).toEqual(['192x192', '512x512', '512x512']);
  expect((await page.request.get('/robots.txt').then((r) => r.text())).replace(/\s+/g, ' ').trim()).toBe('User-agent: * Disallow: /');
  expect((await page.request.get('/')).headers()['x-robots-tag']).toContain('noindex');
  await ctx.close();
});
