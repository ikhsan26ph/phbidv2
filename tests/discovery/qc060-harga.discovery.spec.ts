import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, tagTest } from '../../src/fixtures/status';

/** QC-060 recheck part 2 (READ-ONLY): expand "Vendor dan Harga" on V2 order detail and capture its text. */
const DIR = path.resolve(__dirname, '../../data/extracts');
const IDS = { ORDL00000224: '5166662d-416f-5c3a-b7e1-ac11336ee8b4', ORDL00001467: 'f5943fc8-a8f2-5a91-8adc-72edb07609f9' };
test('QC-060 V2 Vendor dan Harga', async ({ browser }, info) => {
  tagTest(info, 'DISC-QC060-HARGA', { module: 'Order', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(10 * 60_000);
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const v = s as V2Session; const page = v.page;
  const out: Record<string, unknown> = {};
  try {
    for (const [code, id] of Object.entries(IDS)) {
      await page.goto(`/order/${id}`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
      await settle(page, 4000);
      const before = await page.evaluate(() => document.body.innerText.includes('Biaya Tambahan') || /Total Harga/i.test(document.body.innerText));
      const hdr = page.getByText('Vendor dan Harga', { exact: true }).first();
      await hdr.scrollIntoViewIfNeeded().catch(() => undefined);
      // no click: section is open by default
      await page.waitForTimeout(2000);
      const sec = await page.evaluate(() => {
        const t = document.body.innerText; const i = t.indexOf('Vendor dan Harga');
        return i < 0 ? null : t.slice(i, i + 2500);
      });
      await hdr.scrollIntoViewIfNeeded().catch(() => undefined);
      await page.screenshot({ path: path.join(DIR, `qc060-v2-harga-${code}.png`) });
      out[code] = { beforeExpandHasHargaText: before, section: sec };
    }
    out.writes = v.writes;
  } finally {
    fs.writeFileSync(path.join(DIR, 'qc060-harga.json'), JSON.stringify(out, null, 1));
    await v.close();
  }
});
