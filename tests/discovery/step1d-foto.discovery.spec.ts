import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { openV2Session, settle } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getRoleCredentials } from '../../src/config/env';

/**
 * STEP1D-FOTO (step 1, GET only): where are foto muat/bongkar, surat jalan, POD?
 * Legacy: open "Lihat Data Tracking" of finished penugasan and record every request (incl. guard-blocked ones),
 * plus clickable photo-ish elements. V2: try penugasan detail routes and record API calls/keys.
 */
const DIR = path.resolve(__dirname, '..', '..', 'data', 'extracts');
const PAGES: Record<LegacySystem, string[]> = {
  darat: ['/home/lihatdatatrackingpenugasan/1800', '/home/lihatdatatrackingpenugasan/1500', '/home/lihatdatatrackingpenugasan/1200', '/home/lihatdatatrackingpenugasan/900'],
  laut: ["/home/lihatdatatracking/eGdud29BWlBnOEZYVjJlRWRhcnl3QT09", "/home/lihatdatatracking/R0QwS0p2cGcxQzAzbjZXRFRySUQrQT09", "/home/lihatdatatracking/dVFKQnlwL2kyakYwa0JDbkJPdVc0QT09", "/home/lihatdatatracking/NVVLY0FIUDRPai91clAwYjNDSTJDdz09"],
};
for (const sys of ['darat', 'laut'] as LegacySystem[]) {
  test(`STEP1D-LEGACY-${sys}`, async ({ browser }, info) => {
    tagTest(info, `STEP1D-LEGACY-${sys}`, { module: `Legacy ${sys} / foto tracking`, layers: ['UI'], roles: ['platform_admin'] });
    test.setTimeout(10 * 60_000);
    const creds = getRoleCredentials('platform_admin');
    if (!creds) block(info, 'no admin credentials');
    const { context, guard, baseUrl } = await newLegacyContext(browser, sys);
    const res: unknown[] = [];
    try {
      const page = await context.newPage();
      const li = await legacyLogin(page, sys, baseUrl, creds!);
      if (!li.ok) block(info, 'login failed');
      for (const p of PAGES[sys]) {
        const from = guard.events.length;
        await page.goto(new URL(p, baseUrl).href, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
        await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
        await page.waitForTimeout(2000);
        const dom = await page.evaluate(() => ({
          text: document.body.innerText.slice(0, 2500),
          clickables: [...document.querySelectorAll('a, button, [onclick], [data-src], [data-img], [data-url]')].map((e) => ({ t: (e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40), href: e.getAttribute('href') ?? '', on: (e.getAttribute('onclick') ?? '').slice(0, 160), data: e.getAttribute('data-src') ?? e.getAttribute('data-img') ?? e.getAttribute('data-url') ?? '' }))
            .filter((x) => /foto|gambar|lihat|surat|pod|bukti|dokumen|img|image|photo/i.test(x.t + x.on + x.data + x.href)).slice(0, 40),
          tail: document.body.innerText.slice(Math.max(0, document.body.innerText.search(/STATUS PENGIRIMAN|Tahapan Tracking|DATA TRACKING/i)), Math.max(0, document.body.innerText.search(/STATUS PENGIRIMAN|Tahapan Tracking|DATA TRACKING/i)) + 2500),
          imgs: [...document.querySelectorAll('img[src]')].map((i) => (i as HTMLImageElement).getAttribute('src') ?? '').filter((x) => !/_resources|sosmed|logo|icon|pelayaran/i.test(x)).slice(0, 20),
          gambar: [...document.querySelectorAll('.lihatgambar, [class*=gambar], [class*=foto], [class*=photo]')].map((e) => ({ cls: e.className, t: (e.textContent ?? '').trim().slice(0, 30), attrs: [...e.attributes].map((a) => `${a.name}=${a.value.slice(0, 120)}`).join(' ; ') })).slice(0, 30),
          scripts: [...document.querySelectorAll('script:not([src])')].map((s) => s.textContent ?? '').join('\n').match(/[^\n]{0,80}(foto|photo|gambar|image|surat_jalan|pod)[^\n]{0,120}/gi)?.slice(0, 30) ?? [],
        }));
        res.push({ page: p, ...dom, requests: guard.events.slice(from).filter((e) => e.category !== 'frontend-page-or-asset').map((e) => `${e.method} ${e.url.slice(0, 160)} ${e.category}/${e.action}`).slice(0, 40) });
      }
    } finally { await context.close(); }
    fs.writeFileSync(path.join(DIR, `step1d-foto-${sys}.json`), JSON.stringify(res, null, 2));
    declareStatus(info, 'PASSED', 'recorded');
  });
}
test('STEP1D-V2', async ({ browser }, info) => {
  tagTest(info, 'STEP1D-V2', { module: 'V2 / foto tracking', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.setTimeout(10 * 60_000);
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const v = s as Exclude<typeof s, { error: string }>;
  const api: string[] = [];
  const keys: Record<string, string[]> = {};
  v.page.on('response', async (r) => {
    const u = new URL(r.url());
    if (!u.pathname.startsWith('/api/') || /auth|notifications|system|setting|organization/.test(u.pathname)) return;
    api.push(`${r.request().method()} ${u.pathname}${u.search} ${r.status()}`);
    try { const j = await r.json(); keys[u.pathname] = JSON.stringify(j).match(/"[A-Za-z]*(foto|photo|image|surat|pod|bukti|dokumen|file|url)[A-Za-z]*"\s*:\s*("[^"]{0,120}"|null|\[[^\]]{0,120})/gi)?.slice(0, 30) ?? []; } catch { /* */ }
  });
  const P = JSON.parse(fs.readFileSync(path.join(DIR, 'v2-penugasan.json'), 'utf8')) as Array<Record<string, any>>;
  const done = P.find((p) => p.status === 'SELESAI')!;
  const out: unknown[] = [];
  await v.page.goto('/penugasan-tracking', { waitUntil: 'domcontentloaded' });
  await settle(v.page, 3000);
  const rowHtml = await v.page.evaluate(() => { const tr = document.querySelector('main table tbody tr'); return tr ? tr.outerHTML.replace(/\s+/g, ' ').slice(0, 3000) : null; });
  out.push({ step: 'list', rowHtml });
  for (const p of [`/penugasan-tracking/${done.id}`, `/penugasan-tracking/${done.penugasanId}`, `/penugasan-tracking/detail/${done.id}`, `/tracking-location?orderCode=${done.orderCode}`, `/progres-pengiriman`]) {
    const n = api.length;
    await v.page.goto(p, { waitUntil: 'domcontentloaded' }).catch(() => undefined);
    await settle(v.page, 3000);
    out.push({ step: p, finalPath: new URL(v.page.url()).pathname, text: (await v.page.evaluate(() => (document.querySelector('main') ?? document.body).innerText)).slice(0, 1500), api: api.slice(n),
      imgs: await v.page.evaluate(() => [...document.querySelectorAll('main img[src]')].map((i) => (i as HTMLImageElement).src).slice(0, 15)),
      thirdParty: [...new Set(v.guard.events.filter((e) => e.category === 'third-party-origin').map((e) => e.url.slice(0, 120)))].slice(0, 10) });
  }
  await v.close();
  fs.writeFileSync(path.join(DIR, 'step1d-foto-v2.json'), JSON.stringify({ done: { orderCode: done.orderCode, id: done.id }, out, keys }, null, 2));
  declareStatus(info, 'PASSED', 'recorded');
});
