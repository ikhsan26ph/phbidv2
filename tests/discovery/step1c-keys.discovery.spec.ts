import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';

/** STEP1C-KEYS (step 1, GET only): full key tree of V2 order detail and penugasan-tracking detail API responses the pages load. */
const DIR = path.resolve(__dirname, '..', '..', 'data', 'extracts');
const tree = (o: unknown, pre = '', out: Record<string, string> = {}, d = 0) => {
  if (d > 6 || o === null || typeof o !== 'object') return out;
  const src = Array.isArray(o) ? o[0] : o;
  if (src === undefined) return out;
  for (const [k, v] of Object.entries(src as Record<string, unknown>)) {
    const p = pre ? `${pre}.${k}` : k;
    out[p] = Array.isArray(v) ? `array(${v.length})` : v === null ? 'null' : typeof v === 'object' ? 'object' : String(v).slice(0, 60);
    if (v && typeof v === 'object') tree(v, p, out, d + 1);
  }
  return out;
};
test('STEP1C-KEYS', async ({ browser }, info) => {
  tagTest(info, 'STEP1C-KEYS', { module: 'V2 / API keys', layers: ['API'], roles: ['platform_admin'] });
  test.setTimeout(10 * 60_000);
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const v = s as Exclude<typeof s, { error: string }>;
  const got: Array<{ path: string; keys: Record<string, string> }> = [];
  v.page.on('response', async (r) => {
    try { const u = new URL(r.url()); if (r.request().method() === 'GET' && /\/api\/(order|penugasan|tracking)/.test(u.pathname)) got.push({ path: u.pathname + u.search, keys: tree(await r.json()) }); } catch { /* */ }
  });
  const O = JSON.parse(fs.readFileSync(path.join(DIR, 'v2-orders.json'), 'utf8')) as Array<Record<string, any>>;
  await v.page.goto(`/order/${O.find((o) => o.orderCode === 'ORDL00001467')!.id}`, { waitUntil: 'domcontentloaded' });
  await settle(v.page, 3000);
  await v.page.goto('/penugasan-tracking', { waitUntil: 'domcontentloaded' });
  await settle(v.page, 3000);
  // open first row detail by clicking a row action that looks like "Detail"/"Lihat" (navigation only)
  const cand = v.page.locator('main').getByRole('button', { name: /detail|lihat/i }).first();
  const before = v.page.url();
  if (await cand.count()) { await cand.click({ timeout: 5000 }).catch(() => undefined); await settle(v.page, 3000); }
  const after = v.page.url();
  const rowsText = await v.page.evaluate(() => document.body.innerText.slice(0, 2500));
  const imgs = await v.page.evaluate(() => [...document.querySelectorAll('img[src]')].map((i) => (i as HTMLImageElement).src).slice(0, 20));
  await v.close();
  fs.writeFileSync(path.join(DIR, 'step1c-keys.json'), JSON.stringify({ got, before, after, rowsText, imgs }, null, 2));
  declareStatus(info, 'PASSED', `${got.length} responses`);
});
