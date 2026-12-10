import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { newLegacyContext } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, tagTest } from '../../src/fixtures/status';
import { getRoleCredentials } from '../../src/config/env';

/**
 * QC-061 recheck (7 Dec, READ-ONLY): lelang detail shipper / jumlah armada / biaya termasuk.
 * V2 staging admin: open /lelang/<id> for the 23 comparable lelang samples (step2-sampel.csv), keep every GET /api JSON
 * response of the page, plus screenshots of the 2 main samples. Legacy: screenshots of Darat 1647 + Laut 1112.
 * Output: data/extracts/qc061-recheck.json + qc061-*.png
 */
const DIR = path.resolve(__dirname, '../../data/extracts');
const OUT = path.join(DIR, 'qc061-recheck.json');
const [head, ...lines] = fs.readFileSync(path.join(DIR, 'step2-sampel.csv'), 'utf8').trim().split(/\r?\n/);
const H = head.split(',');
const ROWS = lines.map((l) => Object.fromEntries(l.split(',').map((v, i) => [H[i], v])))
  .filter((r) => r.menu.toLowerCase() === 'lelang' && r.v2Id && /^\d+$/.test(r.legacyId));
const MAIN = ['FTL-MDR-02/270525', 'FCL-NRM-02/271026'];
const res: Record<string, any> = { at: new Date().toISOString(), samples: ROWS.length, v2: {} };
const save = () => fs.writeFileSync(OUT, JSON.stringify(res, null, 1));

test.describe.configure({ mode: 'serial' });

test('QC-061 V2 staging lelang detail + API', async ({ browser }, info) => {
  tagTest(info, 'DISC-QC061-V2', { module: 'Lelang', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.setTimeout(40 * 60_000);
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const v = s as V2Session; const page = v.page;
  const apiLog: Array<{ url: string; status: number; json: unknown }> = [];
  page.on('response', async (r) => {
    if (r.request().method() !== 'GET' || !/\/api\//.test(r.url())) return;
    if (!(r.headers()['content-type'] ?? '').includes('json')) return;
    apiLog.push({ url: r.url(), status: r.status(), json: await r.json().catch(() => null) });
  });
  try {
    for (const r of ROWS) {
      const i0 = apiLog.length;
      await page.goto(`/lelang/${r.v2Id}`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
      await settle(page, 4000);
      await page.getByText('Peserta Lelang').first().waitFor({ timeout: 30_000 }).catch(() => undefined);
      await page.waitForTimeout(1500);
      if (MAIN.includes(r.v2Code)) await page.screenshot({ path: path.join(DIR, `qc061-v2-${r.v2Code.replace(/\//g, '_')}.png`), fullPage: true });
      const calls = apiLog.slice(i0);
      res.v2[r.v2Code] = {
        no: r.no, sys: r.sys, legacyId: r.legacyId, v2Id: r.v2Id,
        apiCalls: calls.map((c) => ({ url: c.url.replace(/^https?:\/\/[^/]+/, ''), status: c.status })),
        apiDetail: calls.filter((c) => c.url.includes(r.v2Id)).map((c) => ({ url: c.url.replace(/^https?:\/\/[^/]+/, ''), json: c.json })),
      };
      save();
    }
    res.writes = v.writes;
  } finally {
    save();
    await v.close();
  }
});

test('QC-061 legacy screenshots', async ({ browser }, info) => {
  tagTest(info, 'DISC-QC061-LEGACY', { module: 'Lelang', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(10 * 60_000);
  const creds = getRoleCredentials('platform_admin');
  if (!creds) block(info, 'no admin credentials');
  for (const [sys, p, name] of [['darat', '/home/detaillelang/1647', 'darat-1647'], ['laut', '/lelang/detaillistLelang/1112', 'laut-1112']] as const) {
    const { context, baseUrl } = await newLegacyContext(browser, sys);
    try {
      const page = await context.newPage();
      const li = await legacyLogin(page, sys, baseUrl, creds!);
      if (!li.ok) { res[`legacy_${name}`] = 'login failed'; continue; }
      await page.goto(`${baseUrl}${p}`, { waitUntil: 'domcontentloaded' }).catch(() => undefined);
      await page.waitForTimeout(3000);
      await page.screenshot({ path: path.join(DIR, `qc061-legacy-${name}.png`), fullPage: true }).catch(() => undefined);
      res[`legacy_${name}`] = 'ok';
    } finally {
      save();
      await context.close();
    }
  }
});
