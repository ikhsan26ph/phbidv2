import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { apiGet } from '../../src/scenarios/rehearsal-impl';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import type { RoleKey } from '../../src/config/env';

/** STEP8-V2-EXTRACT (GET only, in-browser fetch through the guard): V2 master/akun lists for step 8 sampling. Output data/extracts/step8-v2.json */
const ENDPOINTS: Record<string, string[]> = {
  platform_admin: ['/api/vendors', '/api/vendors/shipper-options', '/api/sub-users', '/api/users', '/api/organizations', '/api/barangs', '/api/consignees', '/api/kemasans', '/api/pelabuhans', '/api/pelayarans', '/api/jenis-kontainers', '/api/jenis-armada', '/api/banks', '/api/units', '/api/sopirs', '/api/armadas', '/api/waktu-perjalanan'],
  transporter: ['/api/vendor/sopirs', '/api/vendor/armadas', '/api/transporter/team/staff'],
  shipper_a: ['/api/sub-users', '/api/barangs', '/api/consignees'],
};
test('STEP8-V2-EXTRACT', async ({ browser }, info) => {
  tagTest(info, 'STEP8-V2-EXTRACT', { module: 'V2 master/akun extract', layers: ['API'], roles: ['platform_admin', 'transporter', 'shipper_a'] });
  test.setTimeout(30 * 60_000);
  const out: Record<string, unknown> = {};
  for (const role of Object.keys(ENDPOINTS) as RoleKey[]) {
    const s = await openV2Session(browser, role);
    if ('error' in s) { out[role] = { error: s.error }; continue; }
    const v = s as V2Session;
    await v.page.goto(role === 'transporter' ? '/vendor-portal/order' : '/order', { waitUntil: 'domcontentloaded' }).catch(() => undefined);
    await settle(v.page, 3000);
    if (!v.authHeader()) { out[role] = { error: 'no auth header' }; await v.close(); continue; }
    const res: Record<string, unknown> = {};
    for (const ep of ENDPOINTS[role]) {
      const rows: unknown[] = [];
      let st = 0, meta: unknown = null;
      for (let pg = 1; pg <= 60; pg++) {
        const r = await apiGet(v, `${ep}?page=${pg}&limit=100`);
        st = r.status;
        if (r.status !== 200 || !r.json) { meta = r.json?.message ?? null; break; }
        const d = Array.isArray(r.json.data) ? r.json.data : Array.isArray(r.json.data?.items) ? r.json.data.items : [];
        rows.push(...d);
        meta = r.json.meta ?? r.json.data?.meta ?? null;
        const tp = Number((meta as any)?.totalPage ?? (meta as any)?.totalPages ?? 0);
        if (!tp || pg >= tp || !d.length) break;
        await v.page.waitForTimeout(150);
      }
      res[ep] = { status: st, meta, n: rows.length, rows };
    }
    out[role] = res;
    await v.close();
  }
  fs.writeFileSync(path.resolve(__dirname, '../../data/extracts/step8-v2.json'), JSON.stringify(out));
  declareStatus(info, 'PASSED', 'extract');
});
