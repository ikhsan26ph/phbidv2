import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { apiGet } from '../../src/scenarios/rehearsal-impl';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';

/** STEP8-UNIT-TABS (read-only): Master Unit tabs (Jenis Armada / Jenis Kontainer / Unit) + GET jenis-armada grouped. Tabs only, no edit. */
test('STEP8-UNIT-TABS', async ({ browser }, info) => {
  tagTest(info, 'STEP8-UNIT-TABS', { module: 'V2 Master Unit tabs', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(5 * 60_000);
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const v = s as V2Session;
  const page = v.page;
  await page.goto('/master/unit'); await settle(page, 3000);
  const out: Record<string, unknown> = { tabs: await page.evaluate(() => [...document.querySelectorAll('[role=tab], button')].map((b) => (b.textContent ?? '').trim()).filter((t) => /jenis|unit|armada|kontainer/i.test(t))) };
  for (const t of ['Jenis Armada', 'Jenis Kontainer', 'Unit']) {
    const tab = page.getByRole('tab', { name: t }).or(page.getByRole('button', { name: t, exact: true })).first();
    if (!(await tab.count())) { out[t] = 'tab tidak ada'; continue; }
    await tab.click().catch(() => undefined); await settle(page, 2000);
    const txt = await page.locator('body').innerText();
    out[t] = { info: (txt.match(/Menampilkan[^\n]*/) ?? [''])[0], rows: (await page.locator('tbody tr').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 25) };
  }
  out.grouped = (await apiGet(v, '/api/jenis-armada/grouped?limit=999')).json;
  fs.writeFileSync(path.resolve(__dirname, '../../data/extracts/step8-unit-tabs.json'), JSON.stringify(out, null, 1));
  declareStatus(info, 'PASSED', 'probe');
});
