import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { newLegacyContext } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getRoleCredentials } from '../../src/config/env';

/** STEP7-LEGACY-INV (GET only): legacy Laut per-order invoice page for the biaya tambahan orders (S1-4/S4-1). PDF links are listed, not opened. */
test('STEP7-LEGACY-INV', async ({ browser }, info) => {
  tagTest(info, 'STEP7-LEGACY-INV', { module: 'Legacy Laut / invoice per order', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(5 * 60_000);
  const creds = getRoleCredentials('platform_admin');
  if (!creds) block(info, 'no creds');
  const { context, baseUrl } = await newLegacyContext(browser, 'laut');
  const page = await context.newPage();
  if (!(await legacyLogin(page, 'laut', baseUrl, creds!)).ok) block(info, 'login');
  const out: unknown[] = [];
  for (const id of (process.env.LEG_IDS ?? '224,1467').split(',')) {
    const resp = await page.goto(new URL(`order/uploadinvoice/${id}`, baseUrl).href, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch((e) => String(e));
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
    const text = (await page.locator('body').innerText().catch(() => '')).slice(-2500);
    const pdfs = await page.evaluate(() => [...new Set([...document.querySelectorAll('a[href]')].map((a) => (a as HTMLAnchorElement).href).filter((h) => /\.pdf/i.test(h)))]);
    out.push({ id, status: typeof resp === 'string' ? resp : resp?.status(), text, pdfs });
  }
  fs.writeFileSync(path.resolve(__dirname, '../../data/extracts/step7-legacy-inv.json'), JSON.stringify(out, null, 2));
  await context.close();
  declareStatus(info, 'PASSED', 'probe');
});
