import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { apiGet } from '../../src/scenarios/rehearsal-impl';

/** DISC-P3B (GET only): key names of list rows (values masked except short org-like strings) for admin and shipper. */
test('DISC-P3B list row keys', async ({ browser }, info) => {
  tagTest(info, 'DISC-P3B', { module: 'Order / Invoice', layers: ['API'], roles: ['platform_admin', 'shipper_a'] });
  test.setTimeout(300_000);
  const out: Record<string, unknown> = {};
  for (const role of ['platform_admin', 'shipper_a'] as const) {
    const r = await openV2Session(browser, role);
    if ('error' in r) block(info, r.error);
    const s = r as V2Session;
    try {
      const o: Record<string, unknown> = {};
      for (const p of ['/api/order', '/api/lelang', '/api/penugasan-tracking', '/api/monitoring-invoice', '/api/monitoring-invoice/metrics', '/api/me/organization']) {
        const res = await apiGet(s, `${p}?page=1&limit=2`);
        const flat: Record<string, string> = {};
        const walk = (v: any, pre: string, d: number) => {
          if (d > 4) return;
          if (Array.isArray(v)) { if (v.length) walk(v[0], `${pre}[]`, d + 1); return; }
          if (v && typeof v === 'object') { for (const [k, x] of Object.entries(v)) walk(x, pre ? `${pre}.${k}` : k, d + 1); return; }
          const sv = String(v);
          flat[pre] = /(shipper|organi|owner|company|perusahaan|status|vendor)/i.test(pre) && sv.length < 70 ? sv : typeof v;
        };
        walk(res.json, '', 0);
        o[p] = { status: res.status, flat };
      }
      out[role] = o;
    } finally {
      await s.close();
    }
  }
  fs.writeFileSync(path.resolve(__dirname, '../../data/extracts/discovery-p3b.json'), JSON.stringify(out, null, 2));
  declareStatus(info, 'PASSED', 'recorded');
});
