import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getConfig } from '../../src/config/env';

/** PHB-MASTER-V2DATA (read-only GET): full lists of provinces, city, kemasans, pelayarans (admin token). Output data/extracts/phb-master/v2-data.json */
test('PHB-MASTER-V2DATA', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-V2DATA', { module: 'Spek PHB001-003 master (V2 data)', layers: ['API'], roles: ['platform_admin'] });
  test.setTimeout(10 * 60_000);
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const v = s as V2Session;
  await v.page.goto('/master/provinsi'); await settle(v.page, 1500);
  const api = getConfig().apiBaseUrl.replace(/\/$/, '');
  const out = await v.page.evaluate(async ({ api, auth, paths }) => {
    const res: Record<string, unknown> = {};
    for (const p of paths) {
      const all: unknown[] = []; let st = 0; let meta: unknown;
      for (let pg = 1; pg <= 20; pg++) {
        const r = await fetch(`${api}/${p}?page=${pg}&limit=100`, { method: 'GET', headers: auth ? { Authorization: auth } : {} });
        st = r.status; const j = await r.json().catch(() => null); meta = j?.meta;
        if (!Array.isArray(j?.data) || j.data.length === 0) break;
        all.push(...j.data);
        if (all.length >= (j?.meta?.totalData ?? 0)) break;
      }
      res[p] = { st, meta, data: all };
    }
    return res;
  }, { api, auth: v.authHeader(), paths: ['provinces', 'city', 'kemasans', 'pelayarans'] });
  fs.writeFileSync(path.resolve(__dirname, '../../data/extracts/phb-master/v2-data.json'), JSON.stringify({ at: new Date().toISOString(), ...out }, null, 1));
  await v.close();
  declareStatus(info, 'PASSED', 'discovery');
});
