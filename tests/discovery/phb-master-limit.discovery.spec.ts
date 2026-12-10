import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getConfig, type RoleKey } from '../../src/config/env';

/** PHB-MASTER-LIMIT (read-only GET): what the lookup URLs used by the forms actually return (row count vs totalData). */
const PATHS = ['city?limit=999', 'city?status=true&limit=999', 'provinces?limit=999', 'provinces?status=true&limit=999', 'kemasans?status=true&limit=1000', 'city?limit=100', 'city?limit=101', 'city?limit=1000', 'pelayarans?limit=999'];
const VPATHS = ['vendor/lookup/wilayah/cities?limit=1000&sortBy=name&sortOrder=asc', 'vendor/lookup/wilayah/provinces', 'vendor/penawaran/pelayaran-options'];
test('PHB-MASTER-LIMIT', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-LIMIT', { module: 'Spek PHB001-003: limit lookup', layers: ['API'], roles: ['platform_admin', 'shipper_a', 'transporter'] });
  test.setTimeout(10 * 60_000);
  const api = getConfig().apiBaseUrl.replace(/\/$/, '');
  const out: Record<string, unknown> = {};
  for (const [role, paths] of [['shipper_a', PATHS], ['transporter', VPATHS]] as Array<[RoleKey, string[]]>) {
    const s = await openV2Session(browser, role);
    if ('error' in s) block(info, s.error);
    const v = s as V2Session;
    await settle(v.page, 1500);
    out[role] = await v.page.evaluate(async ({ api, auth, paths }) => {
      const res: unknown[] = [];
      for (const p of paths) {
        const r = await fetch(`${api}/${p}`, { method: 'GET', headers: auth ? { Authorization: auth } : {} });
        const t = await r.text(); let j: any = null; try { j = JSON.parse(t); } catch { /* */ }
        const d = Array.isArray(j?.data) ? j.data : Array.isArray(j?.data?.items) ? j.data.items : null;
        res.push({ p, st: r.status, rows: d?.length, meta: j?.meta, inactive: d ? d.filter((x: any) => x.status === false).length : undefined, names: d ? d.map((x: any) => x.name ?? x.label ?? x.nama).slice(0, 400) : undefined, err: r.status >= 400 ? t.slice(0, 200) : undefined });
      }
      return res;
    }, { api, auth: v.authHeader(), paths });
    await v.close();
  }
  fs.writeFileSync(path.resolve(__dirname, '../../data/extracts/phb-master/limit.json'), JSON.stringify(out, null, 1));
  declareStatus(info, 'PASSED', 'discovery');
});
