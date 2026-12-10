import fs from 'node:fs';
import { test } from '@playwright/test';
import { newLegacyContext } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { block, tagTest } from '../../src/fixtures/status';
import { getRoleCredentials } from '../../src/config/env';

/**
 * QC-054 / status penawaran (read-only, legacy Laut admin): same-origin GET of /lelang/detaillistLelang/<id> HTML
 * (no clicks) for the lelang where V2 shows INPUT_HARGA vs INPUT_PENAWARAN; keeps every table as text rows.
 * IDs: QC054_LAUT_IDS (comma list). Output: data/extracts/qc054-laut-penawaran-detail.json
 */
test('QC-054: legacy Laut lelang detail tables', async ({ browser }, info) => {
  tagTest(info, 'DISC-QC054-LAUT-DETAIL', { module: 'Migrasi akun', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(30 * 60_000);
  const ids = (process.env.QC054_LAUT_IDS ?? '').split(',').filter(Boolean);
  const creds = getRoleCredentials('platform_admin');
  if (!creds || !ids.length) block(info, 'no admin credentials or ids');
  const { context, baseUrl } = await newLegacyContext(browser, 'laut');
  try {
    const page = await context.newPage();
    const li = await legacyLogin(page, 'laut', baseUrl, creds!);
    if (!li.ok) block(info, 'legacy laut login failed');
    const rows = await page.evaluate(async (ids) => {
      const out: Record<string, unknown> = {};
      for (const id of ids) {
        const r = await fetch('/lelang/detaillistLelang/' + id, { credentials: 'same-origin' });
        const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
        const tables = [...doc.querySelectorAll('table')].map((t) => [...t.querySelectorAll('tr')].map((tr) => [...tr.querySelectorAll('th,td')].map((td) => (td.textContent ?? '').replace(/\s+/g, ' ').trim())));
        const text = (doc.body?.textContent ?? '').replace(/\s+/g, ' ').trim();
        out[id] = { status: r.status, tables, text: text.slice(0, 6000) };
      }
      return out;
    }, ids);
    fs.writeFileSync('data/extracts/qc054-laut-penawaran-detail.json', JSON.stringify({ at: new Date().toISOString(), rows }, null, 1));
  } finally {
    await context.close();
  }
});
