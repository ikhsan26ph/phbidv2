import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getConfig } from '../../src/config/env';
import { ATT } from '../../src/reporting/annotations';

/**
 * LEG-SEARCH-<system>: observe the structure of the approved legacy list-query POST responses
 * (order and lelang lists): status, content type, size, JSON key shape or HTML row counts, and the
 * numeric paging fields of the request. No row content is stored.
 */
const AUTH_DIR = path.resolve(__dirname, '..', '..', '.auth');
const LIST: Record<LegacySystem, Array<{ name: string; path: string; post: RegExp }>> = {
  laut: [
    { name: 'order', path: '/order/orderlist', post: /\/order\/search_order_list/ },
    { name: 'lelang', path: '/lelang/listlelang', post: /\/lelang\/search_list_lelang/ },
  ],
  darat: [
    { name: 'order', path: '/orderlist', post: /\/orderlist\/search_order_list/ },
    { name: 'lelang', path: '/adminprahu/daftarlelang', post: /\/home\/searchdaftarlelang/ },
  ],
};

for (const sys of ['laut', 'darat'] as LegacySystem[]) {
  test(`LEG-SEARCH-${sys} response structure of list queries (admin)`, async ({ browser }, info) => {
    tagTest(info, `LEG-SEARCH-${sys}`, { module: `Legacy ${sys} / Daftar`, layers: ['UI'], roles: ['platform_admin'] });
    test.setTimeout(240_000);
    const state = path.join(AUTH_DIR, `legacy-${sys}-platform_admin.json`);
    if (!fs.existsSync(state)) block(info, `no legacy ${sys} admin session`);
    if (!getConfig().guard.readPostApproved) block(info, 'READ_POST_APPROVED not set (user decision A required)');
    const { context, guard, baseUrl } = await newLegacyContext(browser, sys, { storageState: state });
    try {
      const page = await context.newPage();
      const out: unknown[] = [];
      for (const l of LIST[sys]) {
        const seen: unknown[] = [];
        page.on('response', async (r) => {
          const u = new URL(r.url());
          if (r.request().method() !== 'POST' || !l.post.test(u.pathname)) return;
          const body = await r.text().catch(() => '');
          const ct = r.headers()['content-type'] ?? '';
          const post = r.request().postData() ?? '';
          const params = Object.fromEntries([...new URLSearchParams(post).entries()].filter(([k]) => /limit|page|offset|start|length|draw/i.test(k)));
          const postKeys = [...new URLSearchParams(post).keys()];
          let shape: unknown = null;
          try {
            const j = JSON.parse(body);
            const num = (o: unknown, d = 0): unknown => (Array.isArray(o) ? { _array: o.length, item: o.length ? num(o[0], d + 1) : null } : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o as Record<string, unknown>).map(([k, v]) => [k, typeof v === 'number' && /total|count|page|limit|draw|record/i.test(k) ? v : d > 2 ? '…' : typeof v === 'string' ? `string(${v.length})` : num(v, d + 1)])) : typeof o);
            shape = num(j);
          } catch {
            shape = { html: { length: body.length, tr: (body.match(/<tr/gi) ?? []).length, td: (body.match(/<td/gi) ?? []).length, paginationHints: (body.match(/pagination|paginate|page-link|halaman/gi) ?? []).length, entryText: (body.match(/(?:Menampilkan|Showing|Total)[^<]{0,80}/i) ?? [''])[0] } };
          }
          seen.push({ status: r.status(), contentType: ct, length: body.length, postKeys, params, shape });
        });
        await page.goto(new URL(l.path, baseUrl).toString(), { waitUntil: 'domcontentloaded', timeout: 45_000 });
        await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined);
        await page.waitForTimeout(3000);
        const dom = await page.evaluate(() => ({
          sizeOptions: [...document.querySelectorAll('select[name=valuelimit] option')].map((o) => (o as HTMLOptionElement).value + '|' + (o.textContent ?? '').trim()).slice(0, 10),
          selectedSize: (document.querySelector('select[name=valuelimit]') as HTMLSelectElement | null)?.value ?? null,
          bodyRows: [...document.querySelectorAll('table')].slice(0, 2).map((t) => ({ id: t.id, rows: t.querySelectorAll('tbody tr').length })),
          pagerHtml: [...document.querySelectorAll('.pagination, [class*=paging], [id*=pagination], [id*=paging]')].slice(0, 2).map((e) => ({ cls: e.className, links: e.querySelectorAll('a, li').length, text: (e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 100) })),
          infoText: [...document.querySelectorAll('[class*=info], [id*=info], [id*=total], [class*=total]')].map((e) => (e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 100)).filter((t) => /\d/.test(t)).slice(0, 5),
        }));
        out.push({ list: l.name, responses: seen, dom });
        page.removeAllListeners('response');
      }
      await info.attach(ATT.discovery, { body: JSON.stringify({ system: sys, out, blocked: guard.blocked().filter((e) => e.category !== 'third-party-origin').map((e) => `${e.method} ${new URL(e.url).pathname} [${e.category}]`) }, null, 2), contentType: 'application/json' });
      declareStatus(info, 'PASSED', `Legacy ${sys}: response structure of list queries recorded. No row content stored.`);
    } finally {
      await context.close();
    }
  });
}
