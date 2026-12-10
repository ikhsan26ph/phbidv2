import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getConfig } from '../../src/config/env';
/** PHB-MASTER-RELPEEK (read-only GET): detail of the QA relation lelang (peserta) + order-form armada options. */
test('PHB-MASTER-RELPEEK', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-RELPEEK', { module: 'Spek PHB001-003: cek lelang relasi (read-only)', layers: ['API'], roles: ['shipper_a'] });
  test.setTimeout(10 * 60_000);
  const s = await openV2Session(browser, (process.env.PEEK_ROLE ?? 'shipper_a') as import('../../src/config/env').RoleKey); if ('error' in s) block(info, s.error);
  const S = s as V2Session; const api = getConfig().apiBaseUrl.replace(/\/$/, '');
  const get = (p: string) => S.page.evaluate(async ({ u, auth }) => { const r = await fetch(u, { headers: auth ? { Authorization: auth } : {} }); return { st: r.status, j: await r.json().catch(() => null) }; }, { u: `${api}/${p}`, auth: S.authHeader() });
  const out: Record<string, unknown> = {};
  for (const p of (process.env.PEEK ?? '').split(',').filter(Boolean)) out[p] = await get(p);
  fs.writeFileSync(path.resolve(__dirname, '../../data/extracts/phb-master/relpeek.json'), JSON.stringify(out, null, 1));
  await S.close(); declareStatus(info, 'PASSED', 'discovery');
});
