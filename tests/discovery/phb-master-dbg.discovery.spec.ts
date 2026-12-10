import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
/** PHB-MASTER-DBG (read-only): kontainer rows in Master Unit + kontrak date picker popup. */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
test('PHB-MASTER-DBG', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-DBG', { module: 'debug selector (read-only)', layers: ['UI'], roles: ['platform_admin', 'shipper_a'] });
  test.setTimeout(10 * 60_000);
  const out: Record<string, unknown> = {};
  const a = await openV2Session(browser, 'platform_admin'); if ('error' in a) block(info, a.error); const A = a as V2Session;
  await A.page.goto('/master/unit', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(A.page, 2500);
  out.tabs = await A.page.evaluate(() => [...document.querySelectorAll('[role=tab], button')].map((b) => (b.textContent ?? '').trim()).filter((t) => /jenis|unit|armada|kontainer/i.test(t)));
  const tab = A.page.getByRole('tab', { name: 'Jenis Kontainer' }).or(A.page.getByRole('button', { name: 'Jenis Kontainer', exact: true })).first();
  out.tabCount = await tab.count();
  if (await tab.count()) { await tab.evaluate((e) => (e as HTMLElement).click()); await settle(A.page, 2500); }
  out.rows = await A.page.evaluate(() => [...document.querySelectorAll('table tbody tr')].map((r) => (r.textContent ?? '').replace(/\s+/g, ' ').trim()).slice(0, 20));
  await A.page.screenshot({ path: path.join(DIR, 'dbg-kontainer.png'), fullPage: true });
  await A.close();
  const s = await openV2Session(browser, 'shipper_a'); if ('error' in s) block(info, s.error); const S = s as V2Session;
  await S.page.goto('/lelang-kontrak/buat', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(S.page, 2500);
  out.ddCandidates = await S.page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => (e as HTMLElement).offsetParent && /DD\/MM\/YYYY/.test(((e as HTMLInputElement).placeholder || '') + (e.children.length === 0 ? e.textContent ?? '' : ''))).map((e) => `${e.tagName}|${(e as HTMLInputElement).placeholder ?? ''}|${e.children.length === 0 ? (e.textContent ?? '').trim() : ''}|${e.className.toString().slice(0, 60)}`));
  const first = S.page.locator('text="DD/MM/YYYY" >> visible=true').first();
  out.firstCount = await S.page.locator('text="DD/MM/YYYY" >> visible=true').count();
  await first.click({ force: true }).catch((e) => { out.clickErr = String(e).slice(0, 200); });
  await S.page.waitForTimeout(1000);
  await S.page.screenshot({ path: path.join(DIR, 'dbg-kontrak-picker.png') });
  out.popup = await S.page.evaluate(() => [...document.querySelectorAll('div')].filter((x) => (x as HTMLElement).offsetParent && /Min\s*Sen\s*Sel/.test(x.textContent ?? '') && x.getBoundingClientRect().height > 150).map((x) => (x.textContent ?? '').replace(/\s+/g, ' ').slice(0, 200)).slice(-1));
  fs.writeFileSync(path.join(DIR, 'dbg.json'), JSON.stringify(out, null, 1));
  await S.close(); declareStatus(info, 'PASSED', 'discovery');
});
