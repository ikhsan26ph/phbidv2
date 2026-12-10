import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getConfig } from '../../src/config/env';

/** PHB-MASTER-DETAIL (read-only GET): detail fields of each master (inUse etc.) for the relation tests. Output: detail.json */
const OUT = path.resolve(__dirname, '../../data/extracts/phb-master/detail.json');
test('PHB-MASTER-DETAIL', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-DETAIL', { module: 'Spek PHB001-003: detail master (read-only)', layers: ['API'], roles: ['platform_admin'] });
  test.setTimeout(10 * 60_000);
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const S = s as V2Session;
  const api = getConfig().apiBaseUrl.replace(/\/$/, '');
  const get = (p: string) => S.page.evaluate(async ({ u, auth }) => {
    const r = await fetch(u, { method: 'GET', headers: auth ? { Authorization: auth } : {} });
    return { st: r.status, j: await r.json().catch(() => null) };
  }, { u: `${api}/${p}`, auth: S.authHeader() });
  const out: Record<string, unknown> = { at: new Date().toISOString() };
  for (const [m, ep] of [['provinsi', 'provinces'], ['kota', 'city'], ['kemasan', 'kemasans'], ['pelayaran', 'pelayarans']]) {
    const l = await get(`${ep}?page=1&limit=100`);
    const rows: any[] = l.j?.data ?? [];
    const details: unknown[] = [];
    const pickRows = m === 'kota' ? rows.slice(0, 5) : rows;
    for (const r of pickRows) { const d = await get(`${ep}/${r.id}`); details.push({ name: r.name, st: d.st, data: d.j?.data ?? d.j }); }
    out[m] = { listKeys: Object.keys(rows[0] ?? {}), details };
  }
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
  await S.close();
  declareStatus(info, 'PASSED', 'discovery');
});
