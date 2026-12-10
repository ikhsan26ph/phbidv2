import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { getRoleCredentials } from '../../src/config/env';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
/** PHB-MASTER-LEGACYJS (read-only GET): save legacy master pages HTML (inline JS) to read the edit/hapus/check handlers. */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master/legacy-html');
test('PHB-MASTER-LEGACYJS', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-LEGACYJS', { module: 'legacy master html (read-only)', layers: ['UI'], roles: ['legacy_admin'] });
  test.setTimeout(10 * 60_000);
  fs.mkdirSync(DIR, { recursive: true });
  const creds = getRoleCredentials('platform_admin'); if (!creds) block(info, 'no creds');
  for (const [sys, paths] of [['darat', ['/adminprahu/masterprovinsi', '/adminprahu/masterkota', '/adminprahu/masterKemasan']], ['laut', ['/adminprahu/masterkemasan', '/adminprahu/pelayaran']]] as Array<[LegacySystem, string[]]>) {
    const { context, baseUrl } = await newLegacyContext(browser, sys);
    const page = await context.newPage();
    const r = await legacyLogin(page, sys, baseUrl, creds!);
    if (!r.ok) block(info, `legacy ${sys} login failed`);
    for (const p of paths) { await page.goto(baseUrl + p, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(2500); fs.writeFileSync(path.join(DIR, `${sys}${p.replace(/\//g, '_')}.html`), await page.content()); }
    await context.close();
  }
  declareStatus(info, 'PASSED', 'discovery');
});
