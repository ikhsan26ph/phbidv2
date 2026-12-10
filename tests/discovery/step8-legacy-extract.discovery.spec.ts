import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getRoleCredentials } from '../../src/config/env';

/**
 * STEP8-LEGACY-EXTRACT: full rows of legacy master/akun lists (user-approved list POSTs 2026-11-27, read-only search).
 * Opens the list page (GET); the page's own list POST is re-sent with a larger `limit` (same endpoint, same params otherwise).
 * Darat Sub User page has two tabs (shipper / transporter) — tabs are clicked to fire their list POST.
 * Output: data/extracts/step8-legacy-<sys>.json  { "<page>": rows[] }
 */
const PAGES_ALL: Record<LegacySystem, string[]> = {
  darat: ['/adminprahu/bidowner', '/adminprahu/bidder', '/adminprahu/subuseradmin', '/home/mastersopir', '/home/masterarmada', '/adminprahu/masterconsignee', '/data/masterjenismuatan', '/data/masterhargabarang', '/adminprahu/masterKemasan', '/adminprahu/masterjeniskendaraan', '/adminprahu/masterbank', '/home/subuser_show?admin=bidowner', '/home/subuser_show?admin=bidder'],
  laut: ['/home/bidowner', '/home/bidder', '/home/subuserbidowner', '/home/subuserbidder', '/adminprahu/subUserAdmin', '/analitik/masterjenismuatan', '/analitik/masterhargabarang', '/adminprahu/masterkemasan', '/adminprahu/masterpelabuhan', '/adminprahu/pelayaran', '/adminprahu/kontainer', '/adminprahu/masterbank'],
};
test('STEP8-LEGACY-EXTRACT', async ({ browser }, info) => {
  tagTest(info, 'STEP8-LEGACY-EXTRACT', { module: 'Legacy master/akun extract', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(30 * 60_000);
  const creds = getRoleCredentials('platform_admin');
  if (!creds) block(info, 'no creds');
  const only = (process.env.LEG_SYS ?? 'darat,laut').split(',') as LegacySystem[];
  for (const sys of only) {
    const { context, baseUrl } = await newLegacyContext(browser, sys);
    const page = await context.newPage();
    if (!(await legacyLogin(page, sys, baseUrl, creds!)).ok) continue;
    const out: Record<string, unknown> = {};
    const notes: Record<string, unknown> = {};
    for (const p of PAGES_ALL[sys].filter((x) => !process.env.LEG_PAGES || process.env.LEG_PAGES.split(',').includes(x))) {
      const got: Record<string, unknown[]> = {};
      await page.route(/\/(search|.*_search|subuser_)/i, async (route) => {
        const req = route.request();
        if (req.method() !== 'POST') return route.continue();
        const body = (req.postData() ?? '').replace(/(^|&)limit=\d+/, `$1limit=${process.env.LEG_LIMIT ?? '5000'}`).replace(/(^|&)pageNow=\d+/, '$1pageNow=1');
        return route.continue({ postData: body });
      });
      const h = async (r: import('@playwright/test').Response) => {
        if (r.request().method() !== 'POST' || /ceklogin|cdn-cgi|events/.test(r.url())) return;
        const t = await r.text().catch(() => '');
        try { const j = JSON.parse(t); if (Array.isArray(j?.datatbl)) got[new URL(r.url()).pathname] = j.datatbl; else notes[`${p} raw`] = t.slice(0, 300); } catch { notes[`${p} raw`] = `${r.status()} ${t.slice(0, 300)}`; }
      };
      page.on('response', h);
      await page.goto(new URL(p, baseUrl).href, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
      await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined);
      if (p.startsWith('/home/subuser_show')) {
        const tabs = await page.locator('a.nav-link, [role=tab], .nav-tabs a, button').filter({ hasText: /shipper|transporter|bid owner|bidder/i }).filter({ visible: true }).all();
        notes[p] = { tabs: await Promise.all(tabs.map((t) => t.innerText().catch(() => ''))) };
        for (const t of tabs) { await t.click().catch(() => undefined); await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined); await page.waitForTimeout(1000); }
      }
      await page.waitForTimeout(1000);
      page.off('response', h);
      await page.unroute(/\/(search|.*_search|subuser_)/i);
      for (const [ep, rows] of Object.entries(got)) out[`${p} ${ep}`] = rows;
      if (!Object.keys(got).length) notes[p] = { ...(notes[p] as object), error: 'no datatbl' };
    }
    fs.writeFileSync(path.resolve(__dirname, `../../data/extracts/step8-legacy-${sys}.json`), JSON.stringify({ notes, lists: out }, null, 1));
    await context.close();
  }
  declareStatus(info, 'PASSED', 'extract');
});
