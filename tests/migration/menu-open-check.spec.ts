import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import type { RoleKey } from '../../src/config/env';

/**
 * STEP9-MENU-OPEN (read-only, user plan step 9, "lanjut 9" 27 Nov). Menus without directly migrated data:
 * open each sidebar page per role, record API failures (>=400), page errors, error/garbled text, empty state,
 * visible numbers and the JSON of dashboard/summary/metrics GET responses (to compare figures with migrated totals).
 * Only navigation + sidebar group expand. Output: data/extracts/menu-open-check.json
 */
const SKIP = /\/(order|lelang|penugasan-tracking|monitoring-invoice|master|manajemen-vendor|pengaturan-akun|akun-saya|penawaran|negosiasi)(\/|$)/;
const KEEP = /live-bidding|lelang-kontrak$/;
const GARBLED = /undefined|NaN|\[object Object\]|Invalid Date|null null/;
test('STEP9-MENU-OPEN', async ({ browser }, info) => {
  tagTest(info, 'STEP9-MENU-OPEN', { module: 'Migrasi / step 9 menu tanpa data migrasi', layers: ['UI'], roles: ['platform_admin', 'shipper_a', 'transporter'] });
  test.setTimeout(60 * 60_000);
  const out: unknown[] = [];
  for (const role of ['platform_admin', 'shipper_a', 'transporter'] as RoleKey[]) {
    const s = await openV2Session(browser, role);
    if ('error' in s) { out.push({ role, error: s.error }); continue; }
    const v = s as V2Session;
    const page = v.page;
    await settle(page, 2500);
    for (const g of await page.locator('aside button, nav button').all()) { await g.click({ timeout: 1500 }).catch(() => undefined); await page.waitForTimeout(150); }
    const links = [...new Set(await page.evaluate(() => [...document.querySelectorAll('a[href]')].map((a) => `${(a.textContent ?? '').trim()}|${new URL((a as HTMLAnchorElement).href).pathname}`)))];
    const pick = links.filter((l) => { const p = l.split('|')[1] ?? ''; return p.startsWith('/') && !/tambah|\/new|edit/.test(p) && (!SKIP.test(p) || KEEP.test(p)); });
    const seen = new Set<string>();
    for (const l of pick) {
      const [label, p] = l.split('|');
      if (seen.has(p)) continue; seen.add(p);
      const f0 = v.failures.length;
      const errs: string[] = [];
      const pe = (e: Error) => errs.push(String(e).slice(0, 200));
      const jsons: unknown[] = [];
      const onResp = async (r: import('@playwright/test').Response) => {
        const u = r.url();
        if (!u.includes('/api/') || r.request().method() !== 'GET' || !/dashboard|summary|metric|stat|monitoring|count|chart|progres|tracking-location|live|kpi/i.test(u) || /notifications\/unread/.test(u)) return;
        try { jsons.push({ url: u.replace(/^https:\/\/[^/]+/, ''), st: r.status(), body: JSON.stringify(await r.json()).slice(0, 3000) }); } catch { jsons.push({ url: u.replace(/^https:\/\/[^/]+/, ''), st: r.status() }); }
      };
      page.on('pageerror', pe); page.on('response', onResp);
      await page.goto(p, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch((e) => errs.push(`goto ${String(e).slice(0, 100)}`));
      await settle(page, 4000);
      page.off('pageerror', pe); page.off('response', onResp);
      const t = await page.locator('body').innerText().catch(() => '');
      const main = t.split(/Akun Saya|Pusat Notifikasi/).pop() ?? t;
      out.push({
        role, label, path: p, final: new URL(page.url()).pathname,
        apiFailures: v.failures.slice(f0), pageErrors: errs,
        errorText: (main.match(/Gagal[^\n]*|Terjadi kesalahan[^\n]*|Oops[^\n]*|Halaman Tidak Tersedia|Something went wrong/i) ?? [null])[0],
        garbled: [...new Set((main.match(new RegExp(`[^\\n]{0,40}(${GARBLED.source})[^\\n]{0,20}`, 'g')) ?? []))].slice(0, 5),
        empty: /Tidak ada data|Belum ada data|Data tidak ditemukan/i.test(main),
        text: main.slice(0, 2500), jsons,
      });
      fs.writeFileSync(path.resolve(__dirname, '../../data/extracts/menu-open-check.json'), JSON.stringify(out, null, 1));
    }
    await v.close();
  }
  declareStatus(info, 'PASSED', `${out.length} halaman dibuka`);
});
