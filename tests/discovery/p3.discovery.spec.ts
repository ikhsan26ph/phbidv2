import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { apiGet } from '../../src/scenarios/rehearsal-impl';
import type { RoleKey } from '../../src/config/env';

/**
 * DISC-P3 (GET only): inputs for RH-05 (shipper data scope), RH-14 (where an access code would show), RH-21 and
 * GET-based counts (invoice / biaya tambahan / penawaran / penugasan). Records list totals, row key names,
 * organisation-like fields, candidate page/API probes. No values of personal data are stored (names of orgs only).
 */
const PAGE_PROBES = ['/invoice', '/keuangan', '/keuangan/invoice', '/monitoring-invoice', '/finance', '/biaya-tambahan', '/penawaran', '/tagihan'];
const API_PROBES = [
  '/api/invoices', '/api/invoice', '/api/finance/invoices', '/api/finance/monitoring-invoice', '/api/monitoring-invoice',
  '/api/biaya-tambahan', '/api/additional-costs', '/api/penawaran', '/api/penawarans', '/api/shipper/invoices', '/api/shipper/finance/invoices',
];
const VENDOR_API_PROBES = ['/api/vendor/finance/monitoring-invoice', '/api/vendor/biaya-tambahan', '/api/vendor/finance/biaya-tambahan', '/api/vendor/penawaran', '/api/vendor/order'];
const LISTS = ['/api/order', '/api/orders', '/api/lelang', '/api/lelang-kontrak', '/api/penugasan-tracking', '/api/lelang/negosiasi', '/api/consignees', '/api/barangs'];

function total(j: any): number | null {
  const m = j?.meta ?? j?.pagination ?? j?.data?.meta ?? j;
  for (const k of ['total', 'totalItems', 'totalData', 'count', 'totalCount']) if (typeof m?.[k] === 'number') return m[k];
  return Array.isArray(j?.data) ? j.data.length : null;
}
function rows(j: any): any[] {
  return Array.isArray(j?.data) ? j.data : Array.isArray(j?.data?.data) ? j.data.data : Array.isArray(j?.items) ? j.items : Array.isArray(j) ? j : [];
}
/** dotted key paths (depth <= 3) */
function keys(o: any, pre = '', d = 0, out: string[] = []): string[] {
  if (!o || typeof o !== 'object' || d > 3) return out;
  for (const [k, v] of Object.entries(o)) {
    out.push(pre + k);
    if (v && typeof v === 'object' && !Array.isArray(v)) keys(v, `${pre}${k}.`, d + 1, out);
    else if (Array.isArray(v) && v[0] && typeof v[0] === 'object') keys(v[0], `${pre}${k}[].`, d + 1, out);
  }
  return out;
}
const get = (o: any, p: string) => p.replace(/\[\]/g, '.0').split('.').reduce((a, k) => (a == null ? a : a[k]), o);

test('DISC-P3 shipper scope, access code, invoice/biaya sources', async ({ browser }, info) => {
  tagTest(info, 'DISC-P3', { module: 'Order / Invoice / Tracking', layers: ['UI', 'API'], roles: ['platform_admin', 'shipper_a', 'transporter'] });
  test.setTimeout(900_000);
  const out: Record<string, any> = {};
  const sessions: V2Session[] = [];
  try {
    for (const role of ['platform_admin', 'shipper_a', 'transporter'] as RoleKey[]) {
      const r = await openV2Session(browser, role);
      if ('error' in r) block(info, `${role}: ${r.error}`);
      const s = r as V2Session;
      sessions.push(s);
      const o: Record<string, any> = { landing: s.landingPath, organization: s.organization() };
      const me = await apiGet(s, '/api/me/organization').catch(() => null);
      o.meOrgKeys = me ? keys(me.json).slice(0, 40) : null;
      o.menu = await s.page.evaluate(() => [...new Set([...document.querySelectorAll('aside a[href], nav a[href]')].map((a) => a.getAttribute('href') ?? ''))].filter((h) => h.startsWith('/')));
      o.lists = {};
      for (const p of role === 'transporter' ? VENDOR_API_PROBES : LISTS) {
        const res = await apiGet(s, `${p}?page=1&limit=100`).catch((e) => ({ status: -1, json: String(e) }));
        const rs = rows(res.json);
        const ks = rs[0] ? keys(rs[0]) : [];
        const orgKeys = ks.filter((k) => /(shipper|organi[sz]ation|bidowner|owner|company|perusahaan|vendor|transporter)(\.|\[\]\.)?(name|nama|id)?$/i.test(k) && !/(Options|count)$/i.test(k));
        const distinct: Record<string, string[]> = {};
        for (const k of orgKeys) distinct[k] = [...new Set(rs.map((x) => get(x, k)).filter((v) => v != null && typeof v !== 'object').map(String))].slice(0, 8);
        o.lists[p] = { status: res.status, total: total(res.json), rows: rs.length, metaKeys: res.json && typeof res.json === 'object' ? Object.keys(res.json).slice(0, 10) : null, orgKeys, distinct, accessLikeKeys: ks.filter((k) => /akses|access|token|pin|otp|kode/i.test(k)) };
      }
      o.apiProbes = {};
      for (const p of role === 'transporter' ? [] : API_PROBES) {
        const res = await apiGet(s, `${p}?page=1&limit=10`).catch(() => ({ status: -1, json: null }));
        o.apiProbes[p] = { status: res.status, total: res.status === 200 ? total(res.json) : null };
      }
      o.pageProbes = {};
      for (const p of role === 'transporter' ? [] : PAGE_PROBES) {
        await s.page.goto(p, { waitUntil: 'domcontentloaded' });
        await settle(s.page, 1500);
        const t = await s.page.evaluate(() => document.body.innerText);
        o.pageProbes[p] = { finalPath: new URL(s.page.url()).pathname, unavailable: /tidak tersedia|tidak ditemukan|404|not found/i.test(t) };
      }
      if (role === 'platform_admin') {
        // RH-14: does any order / tracking payload or detail page show an access code?
        const t = await apiGet(s, '/api/penugasan-tracking?page=1&limit=5');
        const first = rows(t.json)[0];
        o.trackingKeys = first ? keys(first).filter((k) => /akses|access|kode|code|token|pin/i.test(k)) : null;
        const ord = rows((await apiGet(s, '/api/order?page=1&limit=5')).json)[0];
        if (ord?.id) {
          const d = await apiGet(s, `/api/order/${ord.id}`);
          o.orderDetailKeys = keys(d.json).filter((k) => /akses|access|kode|code|token|pin/i.test(k));
          await s.page.goto(`/order/${ord.id}`, { waitUntil: 'domcontentloaded' });
          await settle(s.page, 3000);
          o.orderDetailLabels = (await s.page.evaluate(() => document.body.innerText)).split('\n').map((x) => x.trim()).filter((x) => /akses|access|kode/i.test(x)).slice(0, 20);
        }
      }
      out[role] = o;
    }
    fs.writeFileSync(path.resolve(__dirname, '../../data/extracts/discovery-p3.json'), JSON.stringify(out, null, 2));
    declareStatus(info, 'PASSED', 'recorded');
  } finally {
    for (const s of sessions) await s.close();
  }
});
