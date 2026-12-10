import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
/** PHB-MASTER-PROVEDIT-UI (READ-ONLY): open Edit of a QA provinsi that has kota, type in the name box, screenshot. Never saved. */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
const NAME = 'QATEST202612021033S Prov';
test('PHB-MASTER-PROVEDIT-UI', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-PROVEDIT-UI', { module: 'QC-075 tampilan (read-only)', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(5 * 60_000);
  const s = await openV2Session(browser, 'platform_admin'); if ('error' in s) block(info, s.error);
  const S = s as V2Session; const page = S.page; const out: Record<string, unknown> = {};
  await page.goto('/master/provinsi', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
  const ter = page.locator('button:not(aside *)').filter({ hasText: /^\s*Terapkan\s*$/ }).first();
  if (!(await ter.isVisible().catch(() => false))) { await page.locator('button:not(aside *)').filter({ hasText: /^\s*Filter\s*$/ }).first().evaluate((e) => (e as HTMLElement).click()); await page.waitForTimeout(800); }
  await page.getByPlaceholder(/Masukkan Provinsi/i).first().fill(NAME); await ter.evaluate((e) => (e as HTMLElement).click()); await settle(page, 2000);
  const row = page.locator('table tbody tr').filter({ hasText: NAME }).first();
  if (!((await row.textContent()) ?? '').includes('QATEST')) block(info, 'QA row not found');
  await row.locator('button').first().evaluate((e) => (e as HTMLElement).click()); await page.waitForTimeout(1500);
  out.afterClickEdit = await page.evaluate(() => [...document.querySelectorAll('[role=dialog]')].filter((e) => (e as HTMLElement).offsetParent !== null).map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()));
  await page.screenshot({ path: path.join(DIR, 'qc075-ui-1-edit-dibuka.png') });
  const inp = page.locator('input:visible').filter({ hasNot: page.locator('aside') }).and(page.locator(`input[value="${NAME}"]`)).last();
  out.nameField = await inp.evaluate((e) => ({ disabled: (e as HTMLInputElement).disabled, readOnly: (e as HTMLInputElement).readOnly }));
  await inp.fill(`${NAME} Ubah`);
  out.valueAfterTyping = await inp.inputValue();
  await page.screenshot({ path: path.join(DIR, 'qc075-ui-2-nama-bisa-diketik.png') });
  await page.locator('button:visible').filter({ hasText: /^\s*Batal\s*$/ }).first().evaluate((e) => (e as HTMLElement).click());
  out.writes = S.writes.map((w) => `${w.method} ${w.path} ${w.status}`);
  fs.writeFileSync(path.join(DIR, 'qc075-ui.json'), JSON.stringify(out, null, 1));
  await S.close(); declareStatus(info, 'PASSED', 'discovery (read-only)');
});
