import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Locator } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';

/** PHB-MASTER-NAMEFILTER (read-only): request + result of the name filter per master, several terms. */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
const PH: Record<string, RegExp> = { provinsi: /Masukkan Provinsi/i, kota: /Masukkan nama kota/i, kemasan: /Masukkan Nama Kemasan/i, pelayaran: /Masukkan Nama Pelayaran/i };
const TERMS: Record<string, string[]> = { pelayaran: ['SAM', 'sam', 'TEMAS', 'zzqqxx', 'A'], kemasan: ['KAR', 'BOX', 'zzqqxx'], provinsi: ['Jawa'], kota: ['Batu'] };
test('PHB-MASTER-NAMEFILTER', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-NAMEFILTER', { module: 'Spek PHB001-003: filter nama (read-only)', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.setTimeout(20 * 60_000);
  const s = await openV2Session(browser, 'platform_admin'); if ('error' in s) block(info, s.error);
  const S = s as V2Session; const page = S.page;
  const js = (l: Locator) => l.evaluate((e) => (e as HTMLElement).click());
  const out: Record<string, unknown> = {};
  for (const [m, terms] of Object.entries(TERMS)) {
    for (const t of terms) {
      await page.goto(`/master/${m}`, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
      await page.locator('table tbody tr').first().waitFor({ timeout: 30_000 }).catch(() => undefined);
      const reqs: string[] = [];
      const on = (r: import('@playwright/test').Response) => { if (/\/api\/(provinces|city|kemasans|pelayarans)\?/.test(r.url())) reqs.push(`${r.status()} ${r.url().replace(/^https:\/\/[^/]+/, '')}`); };
      page.on('response', on);
      await js(page.locator('button:not(aside *)').filter({ hasText: /^\s*Filter\s*$/ }).first()); await page.waitForTimeout(900);
      const inputs = await page.locator('input').evaluateAll((els) => els.filter((e) => (e as HTMLElement).offsetParent).map((e) => e.getAttribute('placeholder')));
      const inp = page.getByPlaceholder(PH[m]).first();
      await inp.fill(t);
      await js(page.locator('button:not(aside *)').filter({ hasText: /^\s*Terapkan\s*$/ }).first());
      await settle(page, 2500); await page.waitForTimeout(1500);
      page.off('response', on);
      const rows = await page.evaluate(() => [...document.querySelectorAll('table tbody tr')].map((r) => (r.textContent ?? '').replace(/\s+/g, ' ').trim()).slice(0, 20));
      const infoTxt = await page.evaluate(() => /Menampilkan[^\n]*data/.exec(document.body.innerText)?.[0] ?? '');
      out[`${m}:${t}`] = { visibleInputs: inputs, requests: reqs, info: infoTxt, rows };
      await page.screenshot({ path: path.join(DIR, `namefilter-${m}-${t}.png`) });
    }
  }
  fs.writeFileSync(path.join(DIR, 'namefilter.json'), JSON.stringify(out, null, 1));
  await S.close();
  declareStatus(info, 'PASSED', 'discovery');
});
