import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
/** PHB-MASTER-RIWAYATDETAIL (read-only): expand a row in Riwayat Perubahan for each master. */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
test('PHB-MASTER-RIWAYATDETAIL', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-RIWAYATDETAIL', { module: 'Riwayat detail (read-only)', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(10 * 60_000);
  const a = await openV2Session(browser, 'platform_admin'); if ('error' in a) block(info, a.error); const A = a as V2Session; const page = A.page;
  const out: Record<string, unknown> = {};
  for (const m of ['provinsi', 'kota', 'kemasan', 'pelayaran']) {
    await page.goto(`/master/riwayat/${m}`, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 3000);
    const before = (await page.locator('body').innerText()).length;
    const target = page.locator('text=/QATEST/ >> visible=true').first();
    if (!(await target.count())) { out[m] = 'tidak ada baris QATEST'; continue; }
    const name = (await target.innerText()).trim();
    await target.click().catch(() => undefined); await page.waitForTimeout(1500);
    const after = await page.locator('body').innerText();
    const idx = after.indexOf(name);
    out[m] = { name, grew: after.length - before, around: after.slice(idx, idx + 700).replace(/\s+/g, ' ') };
    await page.screenshot({ path: path.join(DIR, `riwayatdetail-${m}.png`), fullPage: true });
  }
  fs.writeFileSync(path.join(DIR, 'riwayatdetail.json'), JSON.stringify(out, null, 1));
  await A.close(); declareStatus(info, 'PASSED', 'discovery');
});
