import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getRoleCredentials } from '../../src/config/env';

/** STEP8-LEGACY-LISTS (GET pages + user-approved list POSTs 2026-11-27). Captures request body + response shape of each master list POST. */
const PAGES: Record<LegacySystem, string[]> = {
  darat: ['/adminprahu/bidowner', '/adminprahu/bidder', '/home/subuser_show', '/adminprahu/subuseradmin', '/home/mastersopir', '/home/masterarmada', '/adminprahu/masterconsignee', '/data/masterjenismuatan', '/data/masterhargabarang', '/adminprahu/masterKemasan', '/adminprahu/masterjeniskendaraan', '/adminprahu/masterbank'],
  laut: ['/home/bidowner', '/home/bidder', '/home/subuserbidowner', '/home/subuserbidder', '/adminprahu/subUserAdmin', '/analitik/masterjenismuatan', '/analitik/masterhargabarang', '/adminprahu/masterkemasan', '/adminprahu/masterpelabuhan', '/adminprahu/pelayaran', '/adminprahu/kontainer', '/adminprahu/masterbank'],
};
test('STEP8-LEGACY-LISTS', async ({ browser }, info) => {
  tagTest(info, 'STEP8-LEGACY-LISTS', { module: 'Legacy master list format', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(20 * 60_000);
  const creds = getRoleCredentials('platform_admin');
  if (!creds) block(info, 'no creds');
  const out: unknown[] = [];
  for (const sys of ['darat', 'laut'] as LegacySystem[]) {
    const { context, guard, baseUrl } = await newLegacyContext(browser, sys);
    const page = await context.newPage();
    if (!(await legacyLogin(page, sys, baseUrl, creds!)).ok) continue;
    for (const p of PAGES[sys]) {
      const posts: unknown[] = [];
      const h = async (r: import('@playwright/test').Response) => {
        if (r.request().method() !== 'POST' || /ceklogin|cdn-cgi|events/.test(r.url())) return;
        const body = await r.text().catch(() => '');
        posts.push({ url: new URL(r.url()).pathname, st: r.status(), req: (r.request().postData() ?? '').slice(0, 600), ct: r.headers()['content-type'], len: body.length, head: body.slice(0, 1200) });
      };
      page.on('response', h);
      const from = guard.events.length;
      await page.goto(new URL(p, baseUrl).href, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
      await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
      await page.waitForTimeout(1500);
      page.off('response', h);
      const blocked = [...new Set(guard.events.slice(from).filter((e: any) => e.action === 'block' && e.method === 'POST' && !/cdn-cgi|events/.test(e.url)).map((e: any) => new URL(e.url).pathname))];
      const pager = await page.evaluate(() => ({ info: (document.body.innerText.match(/(Menampilkan|Showing)[^\n]*/) ?? [''])[0], selects: [...document.querySelectorAll('select')].map((s) => `${s.getAttribute('name') ?? s.id}:${[...s.options].map((o) => o.value).slice(0, 8).join('/')}`) }));
      const rows = await page.locator('table tbody tr').count();
      out.push({ sys, page: p, posts, blocked, pager, rows });
    }
    await context.close();
  }
  fs.writeFileSync(path.resolve(__dirname, '../../data/extracts/step8-legacy-lists.json'), JSON.stringify(out, null, 1));
  declareStatus(info, 'PASSED', 'discovery');
});
