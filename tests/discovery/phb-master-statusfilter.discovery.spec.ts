import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Locator } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';

/** PHB-MASTER-STATUSFILTER (read-only): which request each master list sends when Filter > Status = Tidak Aktif / Aktif. */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
test('PHB-MASTER-STATUSFILTER', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-STATUSFILTER', { module: 'Spek PHB001-003: filter status (read-only)', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.setTimeout(15 * 60_000);
  const s = await openV2Session(browser, 'platform_admin'); if ('error' in s) block(info, s.error);
  const S = s as V2Session; const page = S.page;
  const js = (l: Locator) => l.evaluate((e) => (e as HTMLElement).click());
  const out: Record<string, unknown> = {};
  for (const m of ['provinsi', 'kota', 'kemasan', 'pelayaran']) {
    for (const st of ['Tidak Aktif', 'Aktif']) {
      const reqs: string[] = [];
      const on = (r: import('@playwright/test').Request) => { if (/\/api\/(provinces|city|kemasans|pelayarans)\?/.test(r.url())) reqs.push(r.url().replace(/^https:\/\/[^/]+/, '')); };
      await page.goto(`/master/${m}`, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2000);
      page.on('request', on);
      await js(page.locator('button:not(aside *)').filter({ hasText: /^\s*Filter\s*$/ }).first()); await page.waitForTimeout(800);
      const trig = page.locator('button:not(aside *)').filter({ hasText: /^\s*(Pilih Status|Semua Status)\s*$/ }).first();
      const native = page.locator('select:not(header select)').filter({ has: page.locator('option', { hasText: 'Tidak Aktif' }) }).first();
      let kind = '';
      if (await native.count()) { await native.selectOption({ label: st }); kind = 'native'; }
      else if (await trig.count()) {
        kind = 'listbox'; await js(trig); await page.waitForTimeout(700);
        const opts = await page.locator('[role=option]:visible').allInnerTexts();
        out[`${m}-options`] = opts;
        await js(page.locator('[role=option]:visible').filter({ hasText: new RegExp(`^\\s*${st}\\s*$`) }).first()); await page.waitForTimeout(500);
      } else kind = 'no status control';
      const shown = await trig.innerText().catch(() => '');
      await page.screenshot({ path: path.join(DIR, `statusfilter-${m}-${st.replace(' ', '')}-before.png`), fullPage: false });
      await js(page.locator('button:not(aside *)').filter({ hasText: /^\s*Terapkan\s*$/ }).first()); await settle(page, 2000);
      page.off('request', on);
      const infoTxt = await page.evaluate(() => /Menampilkan[^\n]*data/.exec(document.body.innerText)?.[0] ?? '');
      const statuses = await page.evaluate(() => [...document.querySelectorAll('table tbody tr')].map((r) => (r.textContent ?? '').includes('Tidak Aktif') ? 'TA' : 'A'));
      out[`${m}-${st}`] = { kind, triggerText: shown, requests: reqs, info: infoTxt, rowStatuses: [...new Set(statuses)] };
      await page.screenshot({ path: path.join(DIR, `statusfilter-${m}-${st.replace(' ', '')}.png`), fullPage: false });
    }
  }
  fs.writeFileSync(path.join(DIR, 'statusfilter.json'), JSON.stringify(out, null, 1));
  await S.close();
  declareStatus(info, 'PASSED', 'discovery');
});
