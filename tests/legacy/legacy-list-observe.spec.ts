import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { captureEvidence } from '../../src/evidence/evidence';
import { ATT } from '../../src/reporting/annotations';

/**
 * LEG-LIST-<system>: observe HOW the legacy admin order/lelang lists load data (structure only):
 * table headers, entry-count text, page-size options, and every non-asset request (method + path +
 * query keys). Navigation only; no clicks. Blocked POSTs show whether lists need POST ajax.
 */
const AUTH_DIR = path.resolve(__dirname, '..', '..', '.auth');
const PAGES: Record<LegacySystem, Array<{ name: string; path: string }>> = {
  laut: [
    { name: 'order', path: '/order/orderlist' },
    { name: 'lelang', path: '/lelang/listlelang' },
    { name: 'nego', path: '/lelang/pengajuannego' },
    { name: 'penugasan', path: '/home/penugasantracking' },
  ],
  darat: [
    { name: 'order', path: '/orderlist' },
    { name: 'lelang', path: '/adminprahu/daftarlelang' },
    { name: 'nego', path: '/home/nego_show' },
    { name: 'penugasan', path: '/home/penugasantracking' },
  ],
};

for (const sys of ['laut', 'darat'] as LegacySystem[]) {
  test(`LEG-LIST-${sys} list pages structure (admin)`, async ({ browser }, info) => {
    tagTest(info, `LEG-LIST-${sys}`, { module: `Legacy ${sys} / Daftar`, layers: ['UI'], roles: ['platform_admin'] });
    test.setTimeout(240_000);
    const state = path.join(AUTH_DIR, `legacy-${sys}-platform_admin.json`);
    if (!fs.existsSync(state)) block(info, `no legacy ${sys} admin session`);
    const { context, guard, baseUrl } = await newLegacyContext(browser, sys, { storageState: state });
    try {
      const page = await context.newPage();
      const out: unknown[] = [];
      for (const p of PAGES[sys]) {
        const reqs: Array<{ m: string; path: string; q: string[]; type: string }> = [];
        const onReq = (r: import('@playwright/test').Request) => {
          const u = new URL(r.url());
          if (u.origin !== new URL(baseUrl).origin || /\.(js|css|png|jpe?g|gif|svg|ico|woff2?|ttf|map)$/i.test(u.pathname)) return;
          reqs.push({ m: r.method(), path: u.pathname, q: [...u.searchParams.keys()], type: r.resourceType() });
        };
        page.on('request', onReq);
        const blockedBefore = guard.events.length;
        const resp = await page.goto(new URL(p.path, baseUrl).toString(), { waitUntil: 'domcontentloaded', timeout: 45_000 }).catch(() => null);
        await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined);
        await page.waitForTimeout(2500);
        page.off('request', onReq);
        const dom = await page.evaluate(() => ({
          finalPath: location.pathname,
          title: document.title,
          tables: [...document.querySelectorAll('table')].slice(0, 3).map((t) => ({ id: t.id, headers: [...t.querySelectorAll('th')].map((h) => (h.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 30)).filter(Boolean).slice(0, 14), bodyRows: t.querySelectorAll('tbody tr').length })),
          entryTexts: [...document.querySelectorAll('.dataTables_info, [class*=info], .pagination-info')].map((e) => (e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 120)).filter(Boolean).slice(0, 4),
          pageSizeOptions: [...document.querySelectorAll('select[name$=_length] option, select.custom-select option')].map((o) => (o.textContent ?? '').trim()).slice(0, 8),
          paginationLinks: document.querySelectorAll('.pagination a, .paginate_button').length,
          filters: [...document.querySelectorAll('input[type=search], input[type=text], select')].map((e) => `${e.tagName.toLowerCase()}:${e.getAttribute('name') ?? e.id ?? ''}`).slice(0, 12),
        }));
        out.push({
          page: p.name,
          requestedPath: p.path,
          status: resp?.status() ?? null,
          ...dom,
          requests: reqs.slice(0, 25),
          blockedDuringPage: guard.events.slice(blockedBefore).filter((e) => e.action === 'block' && e.category !== 'third-party-origin').map((e) => `${e.method} ${new URL(e.url).pathname} [${e.category}]`),
        });
        await captureEvidence(page, info, `LEG-LIST-${sys}-${p.name}`).catch(() => undefined);
      }
      await info.attach(ATT.discovery, { body: JSON.stringify({ system: sys, pages: out }, null, 2), contentType: 'application/json' });
      declareStatus(info, 'PASSED', `Legacy ${sys}: structure of ${PAGES[sys].length} list pages recorded. No data compared yet.`);
    } finally {
      await context.close();
    }
  });
}
