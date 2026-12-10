import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import type { RoleKey } from '../../src/config/env';
/** PHB-MASTER-RELFORMS3 (READ-ONLY, writes blocked): Consignee / Pelabuhan / Waktu Perjalanan tambah forms (kota fields). */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
const out: Record<string, unknown> = {};
const js = (l: Locator) => l.evaluate((e) => (e as HTMLElement).click());
async function snap(page: Page, k: string) {
  out[k] = await page.evaluate(() => { const vis = (e: Element) => (e as HTMLElement).offsetParent !== null && !e.closest('aside, header'); return { url: location.pathname, headings: [...document.querySelectorAll('h1,h2,h3,h4')].filter(vis).map((h) => (h.textContent ?? '').trim()), labels: [...document.querySelectorAll('label')].filter(vis).map((l) => (l.textContent ?? '').replace(/\s+/g, ' ').trim()), buttons: [...new Set([...document.querySelectorAll('button, a')].filter(vis).map((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 50))], inputs: [...document.querySelectorAll('input, textarea')].filter(vis).map((i) => `${(i as HTMLInputElement).type}:${i.getAttribute('placeholder') ?? ''}`) }; });
  fs.writeFileSync(path.join(DIR, 'relforms3.json'), JSON.stringify(out, null, 1));
  await page.screenshot({ path: path.join(DIR, `relforms3-${k}.png`), fullPage: true }).catch(() => undefined);
}
test('PHB-MASTER-RELFORMS3', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-RELFORMS3', { module: 'peta form consignee/pelabuhan/waktu perjalanan (read-only)', layers: ['UI'], roles: ['platform_admin', 'shipper_a'] });
  test.setTimeout(15 * 60_000);
  for (const [role, items] of [['shipper_a', [['consignee-list', '/master/consignee', ''], ['consignee-tambah', '/master/consignee', 'Tambah Consignee'], ['wp-list', '/master/waktu-perjalanan', ''], ['wp-tambah', '/master/waktu-perjalanan/tambah', '']]], ['platform_admin', [['pelabuhan-list', '/master/pelabuhan', ''], ['pelabuhan-tambah', '/master/pelabuhan/tambah', ''], ['admin-wp-list', '/master/waktu-perjalanan', '']]]] as Array<[RoleKey, string[][]]>) {
    const s = await openV2Session(browser, role); if ('error' in s) block(info, s.error); const S = s as V2Session;
    for (const [k, u, btn] of items) {
      await S.page.goto(u, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(S.page, 3000);
      if (btn) { const b = S.page.locator('button:visible, a:visible').filter({ hasText: new RegExp(btn) }).first(); if (await b.count()) { await js(b); await S.page.waitForTimeout(1500); } }
      await snap(S.page, k);
    }
    out[`${role}-writes`] = S.writes.map((w) => `${w.method} ${w.path}`);
    await S.close();
  }
  fs.writeFileSync(path.join(DIR, 'relforms3.json'), JSON.stringify(out, null, 1));
  declareStatus(info, 'PASSED', 'discovery (read-only)');
});
