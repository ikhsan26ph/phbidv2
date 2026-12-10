import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';

/** DISC-RH-FIX: text structure of tracking "Per Lokasi" (RH-12) and Laut "Data Barang" (RH-07). GET + toggles only. */
test('DISC-RH-FIX tracking per-lokasi and laut barang', async ({ browser }, info) => {
  tagTest(info, 'DISC-RH-FIX', { module: 'Tracking / Order', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(300_000);
  const r = await openV2Session(browser, 'platform_admin');
  if ('error' in r) block(info, r.error);
  const s = r as V2Session;
  const out: Record<string, unknown> = {};
  const mask = (t: string) => t.split('\n').map((x) => x.trim()).filter(Boolean).map((x) => x.replace(/\d/g, '#').slice(0, 70));
  try {
    const orders = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../data/extracts/v2-orders.json'), 'utf8')) as Array<Record<string, string>>;
    const laut = orders.find((o) => o.orderCode === 'ORDL00001119')!;
    await s.page.goto(`/order/${laut.id}`, { waitUntil: 'domcontentloaded' });
    await settle(s.page, 4000);
    const t = await s.page.evaluate(() => document.body.innerText);
    out.lautBarang = mask(t.slice(t.indexOf('Data Barang'), t.indexOf('Data Barang') + 1500));
    // tracking detail for ORDD00002657
    await s.page.goto('/penugasan-tracking', { waitUntil: 'domcontentloaded' });
    await settle(s.page, 3000);
    await s.page.getByRole('button', { name: 'Filter', exact: true }).first().click();
    await s.page.waitForTimeout(600);
    await s.page.getByPlaceholder('Masukkan ID Order').first().fill('ORDD00002657');
    await s.page.getByRole('button', { name: 'Terapkan', exact: true }).first().click();
    const row = s.page.locator('table tbody tr', { hasText: 'ORDD00002657' }).first();
    await row.waitFor({ state: 'visible', timeout: 30_000 });
    const detail = s.page.getByText('Detail', { exact: true }).first();
    for (let i = 0; i < 3; i++) {
      await row.locator('button[title="Aksi"]').first().click();
      if (await detail.waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false)) {
        await s.page.waitForTimeout(500);
        if (await detail.click({ timeout: 5000 }).then(() => true).catch(() => false)) break;
      }
      await s.page.keyboard.press('Escape');
      await s.page.waitForTimeout(800);
    }
    await s.page.waitForURL((u) => u.pathname !== '/penugasan-tracking', { timeout: 120_000 });
    await settle(s.page, 4000);
    const perLok = await s.page.evaluate(() => document.body.innerText);
    out.perLokasi = mask(perLok.slice(perLok.indexOf('History Tracking'), perLok.indexOf('History Tracking') + 2500));
    await s.page.getByRole('button', { name: 'Timeline', exact: true }).first().click();
    await s.page.waitForTimeout(1000);
    const tl = await s.page.evaluate(() => document.body.innerText);
    out.timeline = mask(tl.slice(tl.indexOf('History Tracking'), tl.indexOf('History Tracking') + 1500));
    fs.writeFileSync(path.resolve(__dirname, '../../data/extracts/discovery-rh-fix.json'), JSON.stringify(out, null, 2));
    declareStatus(info, 'PASSED', 'recorded');
  } finally {
    await s.close();
  }
});
