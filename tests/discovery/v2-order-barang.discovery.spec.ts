import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getConfig } from '../../src/config/env';
import { ATT } from '../../src/reporting/annotations';

/** DISC-BARANG: full-page capture and DOM outline of an old order detail (Data Barang). Navigation only. */
test('DISC-BARANG old order detail outline', async ({ browser }, info) => {
  tagTest(info, 'DISC-BARANG', { module: 'Order', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(300_000);
  if (getConfig().guard.unverifiedGet !== 'log') block(info, 'GUARD_UNVERIFIED_GET=log not configured');
  const f = path.resolve(__dirname, '..', '..', 'data', 'extracts', 'v2-orders.json');
  if (!fs.existsSync(f)) block(info, 'v2-orders.json missing');
  const orders = JSON.parse(fs.readFileSync(f, 'utf8')) as Array<Record<string, unknown>>;
  const o = orders.filter((x) => x.legacySource === 'DARAT').sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))[0];
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const sess = s as Exclude<typeof s, { error: string }>;
  try {
    if (!sess.loginOk) block(info, 'login not established');
    await sess.page.goto(`/order/${o.id}`, { waitUntil: 'domcontentloaded' });
    await settle(sess.page, 4000);
    const outline = await sess.page.evaluate(() => {
      const h = [...document.querySelectorAll('h1,h2,h3,h4,button')].find((e) => (e.textContent ?? '').trim() === 'Data Barang');
      const box = h?.closest('section, div[class*=rounded]') ?? null;
      const skel = (e: Element, d = 0): string => (d > 5 ? '' : `<${e.tagName.toLowerCase()}${e.getAttribute('role') ? ' role=' + e.getAttribute('role') : ''}${e.className && typeof e.className === 'string' ? ' c=' + e.className.slice(0, 18) : ''}>${e.children.length === 0 ? (e.textContent ?? '').trim().slice(0, 14) : [...e.children].map((c) => skel(c, d + 1)).join('')}`);
      return { found: !!box, text: (box?.textContent ?? '').replace(/\s+/g, ' ').slice(0, 400), skeleton: box ? skel(box).slice(0, 1500) : '', tables: document.querySelectorAll('table').length, expanded: box?.querySelectorAll('[aria-expanded]').length ?? 0 };
    });
    await sess.page.screenshot({ path: info.outputPath('full.png'), fullPage: true });
    await info.attach('evidence:DISC-BARANG-full', { path: info.outputPath('full.png'), contentType: 'image/png' });
    await info.attach(ATT.discovery, { body: JSON.stringify({ code: o.orderCode, outline }, null, 2), contentType: 'application/json' });
    declareStatus(info, 'PASSED', 'outline recorded');
  } finally {
    await sess.close();
  }
});
