import path from 'node:path';
import fs from 'node:fs';
import { test } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';

/** STEP8-FILTER-DEBUG (read-only): how the vendor + barang list filters apply; what "Lihat detail" opens on sub users. */
test('STEP8-FILTER-DEBUG', async ({ browser }, info) => {
  tagTest(info, 'STEP8-FILTER-DEBUG', { module: 'V2 filter debug', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(10 * 60_000);
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const page = (s as V2Session).page;
  const api: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/') && /vendors|barangs|sub-users/.test(r.url())) api.push(`${r.method()} ${r.url().replace(/^https:\/\/[^/]+/, '')}`); });
  const out: Record<string, unknown> = {};
  for (const [p, ph, val] of [['/manajemen-vendor', 'Masukkan Email', 'bidder-1@cutradition.com'], ['/master/barang', 'Masukkan Nama Barang', 'Ampul Water']]) {
    await page.goto(p); await settle(page, 2500);
    const a0 = api.length;
    const box = page.getByPlaceholder(ph).first();
    await box.fill(val); await page.waitForTimeout(1500);
    const afterFill = api.slice(a0);
    const btns = await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => (b as HTMLElement).offsetParent).map((b) => (b.textContent ?? '').trim()).filter(Boolean).slice(-15));
    await box.press('Enter'); await settle(page, 2000);
    const afterEnter = api.slice(a0);
    out[p] = { afterFill, afterEnter, btns, rows: (await page.locator('tbody tr').allInnerTexts()).slice(0, 3).map((x) => x.replace(/\s+/g, ' ').slice(0, 120)) };
    await page.screenshot({ path: path.resolve(__dirname, `../../data/extracts/step8-dbg${p.replace(/\//g, '_')}.png`) });
  }
  await page.goto('/pengaturan-akun'); await settle(page, 2500);
  const row = page.locator('tbody tr').filter({ hasText: '@' }).first();
  const b = row.locator('button[title="Lihat detail"], button[aria-label="Lihat detail"]').first();
  out.lihatCount = await b.count();
  const before = await page.evaluate(() => document.body.innerText);
  await b.click().catch((e) => { out.lihatErr = String(e).slice(0, 200); });
  await settle(page, 2000);
  out.lihatUrl = page.url();
  out.lihatNew = (await page.evaluate(() => document.body.innerText)).split('\n').filter((l) => l.trim() && !before.includes(l)).slice(0, 30);
  await page.screenshot({ path: path.resolve(__dirname, '../../data/extracts/step8-dbg-lihat.png') });
  fs.writeFileSync(path.resolve(__dirname, '../../data/extracts/step8-filter-debug.json'), JSON.stringify(out, null, 1));
  declareStatus(info, 'PASSED', 'debug');
});
