import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { block, declareStatus, notExecuted, tagTest } from '../../src/fixtures/status';
import { getConfig, getRoleCredentials } from '../../src/config/env';
import { ATT } from '../../src/reporting/annotations';

/**
 * LEG-EXTRACT-<system>: read the legacy admin Order and Lelang lists using the pages' own controls
 * (page size 100 via #valuelimit, then "Selanjutnya"). Only the approved list-query POSTs are sent
 * (READ_POST_EXCEPTIONS); no action buttons are clicked. Fresh login per run (stored sessions go stale).
 * Runs only with EXTRACT_LEGACY=1. Output: data/extracts/legacy-<system>-<list>.json (git-ignored;
 * business data) + legacy-summary.json (counts and field names only).
 */
const OUT = path.resolve(__dirname, '..', '..', 'data', 'extracts');
const LISTS: Record<LegacySystem, Array<{ name: 'order' | 'lelang'; path: string; post: RegExp }>> = {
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
  test(`LEG-EXTRACT-${sys} order and lelang lists (admin)`, async ({ browser }, info) => {
    tagTest(info, `LEG-EXTRACT-${sys}`, { module: `Legacy ${sys} / Daftar`, layers: ['UI'], roles: ['platform_admin'] });
    test.setTimeout(900_000);
    if (process.env.EXTRACT_LEGACY !== '1') notExecuted(info, 'set EXTRACT_LEGACY=1 to run (about 40 list-query POSTs per system)');
    const cfg = getConfig();
    const creds = getRoleCredentials('platform_admin');
    if (!creds) block(info, 'no admin credentials');
    if (!cfg.guard.readPostApproved) block(info, 'READ_POST_APPROVED not set');

    const { context, guard, baseUrl } = await newLegacyContext(browser, sys);
    try {
      const page = await context.newPage();
      const li = await legacyLogin(page, sys, baseUrl, creds!);
      if (!li.ok) block(info, `legacy ${sys} login not established (${li.landing})`);

      const sfPrev = path.join(OUT, `legacy-${sys}-summary.json`);
      const summary: Record<string, unknown> = { ...(fs.existsSync(sfPrev) ? JSON.parse(fs.readFileSync(sfPrev, 'utf8')) : {}), system: sys, extractedAt: new Date().toISOString() };
      const only = (process.env.EXTRACT_LISTS ?? 'order,lelang').split(',');
      for (const l of LISTS[sys].filter((x) => only.includes(x.name))) {
        let exitReason = 'rows>=total';
        const rows: Array<Record<string, unknown>> = [];
        const limits = new Set<string>();
        const limitsSeen = new Set<string>();
        let collecting = false;
        let pages = 0;
        const parseErrors: Array<{ page: number; status: number; length: number; headChars: string }> = [];
        const pending: Array<Promise<void>> = [];
        const handle = async (r: import('@playwright/test').Response): Promise<void> => {
          const u = new URL(r.url());
          if (r.request().method() !== 'POST' || !l.post.test(u.pathname)) return;
          const post = new URLSearchParams(r.request().postData() ?? '');
          if (!collecting) return; // ignore the initial page-load query (limit 20); count only queries after choosing size 100
          limitsSeen.add(String(post.get('limit')));
          const text = await r.text().catch(() => '');
          try {
            let j: { datatbl?: Array<Record<string, unknown>> };
            try {
              j = JSON.parse(text);
            } catch {
              j = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); // tolerate stray text around the JSON
            }
            if (Array.isArray(j.datatbl)) {
              limits.add(`${post.get('pageNow')}`);
              pages++;
              for (const row of j.datatbl) {
                const slim: Record<string, unknown> = {};
                for (const [k, v] of Object.entries(row)) if (!(typeof v === 'string' && v.length > 200) && !/^(action_menu|lihat_daftar_order)/.test(k)) slim[k] = v;
                rows.push({ _page: Number(post.get('pageNow')), ...slim });
              }
            }
          } catch {
            parseErrors.push({ page: Number(post.get('pageNow')), status: r.status(), length: text.length, headChars: text.slice(0, 30).replace(/[^\x20-\x7e]/g, '?') });
          }
        };
        page.on('response', (r) => void pending.push(handle(r)));

        await page.goto(new URL(l.path, baseUrl).toString(), { waitUntil: 'domcontentloaded', timeout: 45_000 });
        await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined);
        await page.waitForTimeout(2500);
        const infoText = async () => (await page.locator('.dataTables_info').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
        const total = Number(/dari\s+([\d.]+)\s+data/.exec(await infoText())?.[1]?.replace(/\./g, '') ?? NaN);

        // page size 100 (the page's own control) -> triggers the list query with limit=100
        collecting = true; // everything from here on was requested after choosing size 100
        await Promise.all([page.waitForResponse((r) => r.request().method() === 'POST' && l.post.test(new URL(r.url()).pathname) && (r.request().postData() ?? '').includes('limit=100'), { timeout: 30_000 }), page.locator('#valuelimit').selectOption('100')]);
        await page.waitForTimeout(500);

        const atEnd = async () => {
          const m = /sampai\s+([\d.]+)\s+dari\s+([\d.]+)/.exec(await infoText());
          return !!m && Number(m[1].replace(/\./g, '')) >= Number(m[2].replace(/\./g, ''));
        };
        for (let guardLoop = 0; guardLoop < 120 && rows.length < total; guardLoop++) {
          if (await atEnd()) { exitReason = 'pager shows last row = total'; break; }
          let next = page.locator('a.paginate_button', { hasText: 'Selanjutnya' }).first();
          if (!(await next.count())) {
            // Observed (Laut order, page 14): the "Selanjutnya" link disappears while a numbered link to the next page exists.
            next = page.locator('a.paginate_button', { hasText: new RegExp(`^\\s*${pages + 1}\\s*$`) }).first();
            if (!(await next.count())) { exitReason = `no next link and no link for page ${pages + 1}`; break; }
          }
          const disabled = await next.evaluate((e) => e.classList.contains('disabled') || e.parentElement?.classList.contains('disabled') === true);
          if (disabled) { exitReason = `next disabled at ${rows.length} rows`; break; }
          await Promise.all([page.waitForResponse((r) => r.request().method() === 'POST' && l.post.test(new URL(r.url()).pathname), { timeout: 30_000 }), next.click()]);
          await page.waitForTimeout(250);
        }
        await Promise.all(pending); // wait for in-flight response handlers (last page was lost to a race before)
        page.removeAllListeners('response');

        const idKey = rows.length ? (['ID', 'decryptedID', 'ID_Order', 'nomor_order'].find((k) => k in rows[0]) ?? '') : '';
        const ids = rows.map((r) => String(r[idKey] ?? ''));
        summary[l.name] = {
          infoTotal: Number.isFinite(total) ? total : null,
          rowsCollected: rows.length,
          uniqueIds: new Set(ids).size,
          idKey,
          pagesFetched: pages,
          parseErrors,
          limitValuesSeen: [...limitsSeen],
          exitReason: rows.length >= total ? 'rows>=total' : exitReason,
          fieldNames: rows.length ? Object.keys(rows[0]).filter((k) => k !== '_page') : [],
        };
        fs.mkdirSync(OUT, { recursive: true, mode: 0o700 });
        const f = path.join(OUT, `legacy-${sys}-${l.name}.json`);
        fs.writeFileSync(f, JSON.stringify(rows));
        fs.chmodSync(f, 0o600);
      }
      const sf = path.join(OUT, `legacy-${sys}-summary.json`);
      fs.writeFileSync(sf, JSON.stringify(summary, null, 2));
      fs.chmodSync(sf, 0o600);
      await info.attach(ATT.discovery, { body: JSON.stringify({ summary, blocked: guard.blocked().filter((e) => e.category !== 'third-party-origin' && !/cdn-cgi|WEBSOCKET/.test(e.url + e.method)).map((e) => `${e.method} ${new URL(e.url).pathname} [${e.category}]`) }, null, 2), contentType: 'application/json' });
      declareStatus(info, 'PASSED', `Legacy ${sys}: lists extracted (counts in summary). Not yet compared with V2.`);
    } finally {
      await context.close();
    }
  });
}
