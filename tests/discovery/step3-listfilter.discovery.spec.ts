import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';

/** STEP3-LISTFILTER (debug, GET only): what does the /order Filter panel send, and what does the list show afterwards? */
test('STEP3-LISTFILTER', async ({ browser }, info) => {
  tagTest(info, 'STEP3-LISTFILTER', { module: 'V2 / list filter', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(5 * 60_000);
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const v = s as Exclude<typeof s, { error: string }>;
  const reqs: string[] = [];
  v.page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/order')) reqs.push(`${r.method()} ${u.pathname}${u.search}`); });
  await v.page.goto('/order', { waitUntil: 'domcontentloaded' });
  await settle(v.page, 3000);
  v.page.on('response', async (r) => { if (r.url().includes('idOrder=')) { try { const j = await r.json(); console.log('RESP', r.url(), JSON.stringify(j.meta), JSON.stringify((j.data ?? []).map((x: any) => [x.orderCode, x.status]))); } catch { /* */ } } });
  await v.page.getByRole('button', { name: /^Filter$/ }).first().click();
  await v.page.waitForTimeout(1000);
  await v.page.screenshot({ path: path.resolve(__dirname, '../../data/extracts/step3-filter-open.png'), fullPage: false });
  const inputs = await v.page.evaluate(() => [...document.querySelectorAll('input')].filter((i) => (i as HTMLElement).offsetParent).map((i) => `${i.getAttribute('placeholder')}`));
  await v.page.getByPlaceholder('Masukkan ID Order').first().fill('ORDL00000718');
  await v.page.waitForTimeout(500);
  const btns = await v.page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => (b as HTMLElement).offsetParent).map((b) => (b.textContent ?? '').trim()).filter((t) => /terapkan|reset|cari/i.test(t)));
  await v.page.getByRole('button', { name: 'Terapkan' }).first().click();
  await settle(v.page, 3000);
  await v.page.screenshot({ path: path.resolve(__dirname, '../../data/extracts/step3-filter-applied.png'), fullPage: false });
  const txt = await v.page.evaluate(() => document.body.innerText.slice(0, 1500));
  console.log(JSON.stringify({ inputs, btns, reqs, txt }, null, 1));
  await v.close();
  declareStatus(info, 'PASSED', 'debug');
});
