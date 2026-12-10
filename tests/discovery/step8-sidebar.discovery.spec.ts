import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';

/** STEP8-SIDEBAR (read-only): expand admin sidebar groups and list every link (to find jenis kontainer / jenis armada pages). */
test('STEP8-SIDEBAR', async ({ browser }, info) => {
  tagTest(info, 'STEP8-SIDEBAR', { module: 'V2 admin sidebar', layers: ['UI'], roles: ['platform_admin'] });
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const page = (s as V2Session).page;
  await page.goto('/master/kemasan'); await settle(page, 2500);
  for (const g of ['Master Wilayah', 'Master Operasional', 'Lelang Spot Rate', 'Lelang Kontrak']) { await page.getByRole('button', { name: g }).first().click().catch(() => undefined); await page.waitForTimeout(600); }
  const links = await page.evaluate(() => [...new Set([...document.querySelectorAll('a[href]')].map((a) => `${(a.textContent ?? '').trim()}|${new URL((a as HTMLAnchorElement).href).pathname}`))]);
  fs.writeFileSync(path.resolve(__dirname, '../../data/extracts/step8-sidebar.json'), JSON.stringify(links, null, 1));
  declareStatus(info, 'PASSED', 'probe');
});
