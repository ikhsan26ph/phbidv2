import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { openV2Session, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getRoleCredentials } from '../../src/config/env';

/**
 * WIL-EXTRACT (GET only): master wilayah data.
 *  - Legacy: the list tables load through POSTs that are NOT approved, so the <select> options rendered in GET pages are
 *    harvested instead (value + text). Dropdowns may hide inactive rows — the report says so.
 *  - V2: the responses of the app's own GET /api/provinces?limit=999 and /api/city?limit=1000 calls.
 * Output (git-ignored): data/extracts/wilayah-<sys>.json
 */
const OUT = path.resolve(__dirname, '../../data/extracts');
const PAGES: Record<LegacySystem, string[]> = {
  laut: ['/adminprahu/masterkota', '/adminprahu/masterpelabuhan', '/adminprahu/masterpetugasapk', '/lelang/carirute'],
  darat: ['/adminprahu/masterkota', '/adminprahu/masterlokasi', '/home/carirute', '/adminprahu/masterharga', '/home/masterarmada', '/adminprahu/masterprovinsi'],
};

for (const sys of ['laut', 'darat'] as LegacySystem[]) {
  test(`WIL-EXTRACT-${sys}`, async ({ browser }, info) => {
    tagTest(info, `WIL-EXTRACT-${sys}`, { module: `Legacy ${sys} / Master wilayah`, layers: ['UI'], roles: ['platform_admin'] });
    test.setTimeout(900_000);
    const creds = getRoleCredentials('platform_admin');
    if (!creds) block(info, 'no admin credentials');
    const { context, baseUrl } = await newLegacyContext(browser, sys);
    const out: Record<string, unknown> = { system: sys, extractedAt: new Date().toISOString(), selects: [] };
    try {
      const page = await context.newPage();
      const li = await legacyLogin(page, sys, baseUrl, creds!);
      if (!li.ok) block(info, `legacy ${sys} login failed (${li.landing})`);
      for (const p of PAGES[sys]) {
        await page.goto(new URL(p, baseUrl).href, { waitUntil: 'domcontentloaded', timeout: 90_000 }).catch(() => undefined);
        await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
        await page.waitForTimeout(1500);
        const sel = await page.evaluate(() => [...document.querySelectorAll('select')].map((s) => ({ id: s.id, name: s.getAttribute('name'), options: [...s.options].map((o) => ({ value: o.value, text: o.text.replace(/\s+/g, ' ').trim(), attrs: Object.fromEntries([...o.attributes].filter((a) => a.name !== 'value').map((a) => [a.name, a.value])) })) })));
        (out.selects as unknown[]).push(...sel.filter((s) => s.options.length > 10).map((s) => ({ page: p, ...s })));
      }
      fs.writeFileSync(path.join(OUT, `wilayah-${sys}.json`), JSON.stringify(out, null, 2));
      declareStatus(info, 'PASSED', 'recorded');
    } finally {
      await context.close();
    }
  });
}

test('WIL-EXTRACT-v2', async ({ browser }, info) => {
  tagTest(info, 'WIL-EXTRACT-v2', { module: 'V2 / Master wilayah', layers: ['API'], roles: ['platform_admin'] });
  test.setTimeout(300_000);
  const opened = await openV2Session(browser, 'platform_admin');
  if ('error' in opened) block(info, opened.error);
  const s = opened as V2Session;
  if (!s.loginOk) { await s.close(); block(info, `login failed (${s.landingPath})`); }
  const got: Record<string, unknown> = {};
  s.page.on('response', async (r) => {
    const u = new URL(r.url());
    if (r.request().method() !== 'GET') return;
    if (u.pathname === '/api/provinces' && u.searchParams.get('limit') === '999') got.provinces = await r.json().catch(() => null);
    if (u.pathname === '/api/city' && Number(u.searchParams.get('limit')) >= 999) got.cities = await r.json().catch(() => null);
    if (u.pathname === '/api/city' && u.searchParams.get('page') === '1') got.cityPage1Meta = (await r.json().catch(() => ({})))?.meta;
    if (u.pathname === '/api/provinces' && u.searchParams.get('page') === '1') got.provincePage1Meta = (await r.json().catch(() => ({})))?.meta;
  });
  try {
    for (const p of ['/master/provinsi', '/master/kota', '/master/kelurahan']) {
      await s.page.goto(p, { waitUntil: 'domcontentloaded', timeout: 90_000 });
      await s.page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
      await s.page.waitForTimeout(2500);
    }
    fs.writeFileSync(path.join(OUT, 'wilayah-v2.json'), JSON.stringify({ extractedAt: new Date().toISOString(), ...got }, null, 2));
    declareStatus(info, 'PASSED', 'recorded');
  } finally {
    await s.close();
  }
});
