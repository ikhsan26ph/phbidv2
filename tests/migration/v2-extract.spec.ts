import fs from 'node:fs';
import path from 'node:path';
import { test } from '../../src/fixtures/test';
import { block, declareStatus, notExecuted, tagTest } from '../../src/fixtures/status';
import { ATT } from '../../src/reporting/annotations';
import { openV2Session, type V2Session } from '../../src/fixtures/v2-session';

/**
 * V2-EXTRACT: read the V2 order and lelang lists through the SAME GET endpoints the UI uses
 * (/api/order, /api/lelang) with pagination, to measure V2 counts and obtain the legacy key fields
 * (legacySource, legacyId, legacyNo) for record-level comparison with legacy.
 *  - Runs only when EXTRACT_V2=1 (it issues ~50 sequential GETs).
 *  - GET only, sequential, small delay between pages. Authorization header is captured in memory
 *    from the page's own request and is never stored.
 *  - Output: data/extracts/v2-*.json (git-ignored; contains business data) + v2-summary.json (counts only).
 */
const OUT = path.resolve(__dirname, '..', '..', 'data', 'extracts');
const ORDER_FIELDS = ['id', 'orderCode', 'legacySource', 'legacyId', 'legacyNo', 'legacyNoLelang', 'noLelang', 'vendorName', 'kotaAsalName', 'kotaTujuanName', 'totalHarga', 'status', 'tipePengiriman', 'serviceType', 'createdAt'];
// LELANG_FIELDS kept for reference only (lelang now keeps all scalar fields)
const LELANG_FIELDS_REF = ['id', 'noLelang', 'legacySource', 'legacyId', 'legacyNo', 'status', 'isKontrak', 'serviceType', 'tipePengiriman', 'metodePengiriman', 'pengirimName', 'penerimaName', 'bukaAt', 'tutupAt', 'createdAt'];

const pick = (o: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));
/** All scalar fields (short strings, numbers, booleans); nested objects/arrays are skipped. Used for lelang so participation counts are kept. */
const scalars = (o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v === null || typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && v.length <= 80)));
const countBy = (rows: Array<Record<string, unknown>>, key: string) => {
  const m: Record<string, number> = {};
  for (const r of rows) m[String(r[key] ?? 'null')] = (m[String(r[key] ?? 'null')] ?? 0) + 1;
  return m;
};
function dupes(rows: Array<Record<string, unknown>>) {
  const seen = new Map<string, number>();
  for (const r of rows) {
    const k = `${r.legacySource}:${r.legacyId}`;
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  return { missingLegacyKey: rows.filter((r) => !r.legacyId).length, duplicateLegacyKeys: [...seen.values()].filter((n) => n > 1).length };
}

void LELANG_FIELDS_REF;

test.describe('v2 extract', () => {
  // Saved sessions go stale (single-use refresh token): log in fresh like the rehearsal scenarios (2026-11-19).
  test('V2-EXTRACT orders and lelang (admin, GET only)', async ({ browser, appConfig }, info) => {
    tagTest(info, 'V2-EXTRACT', { module: 'Migrasi / V2', layers: ['API'], roles: ['platform_admin'] });
    test.setTimeout(900_000);
    if (process.env.EXTRACT_V2 !== '1') notExecuted(info, 'set EXTRACT_V2=1 to run (about 50 sequential GET requests)');
    if (appConfig.guard.unverifiedGet !== 'log') block(info, 'GUARD_UNVERIFIED_GET=log not configured');

    const opened = await openV2Session(browser, 'platform_admin');
    if ('error' in opened) block(info, opened.error);
    const session = opened as V2Session;
    if (!session.loginOk) { await session.close(); block(info, `login not established (${session.landingPath})`); }
    const page = session.page;
    let ok = false;
    const apiOrigin = new URL(appConfig.apiBaseUrl).origin;
    let auth: string | undefined;
    let lelangTab: string | null = null;
    page.on('request', (r) => {
      const u = new URL(r.url());
      if (u.origin !== apiOrigin || r.method() !== 'GET') return;
      const h = r.headers()['authorization'];
      if (h) auth = h;
      if (u.pathname === '/api/lelang') lelangTab = u.searchParams.get('tab');
    });
    const settle = async () => {
      await page.waitForFunction(() => document.querySelector('aside a[href], nav a[href]') && !document.querySelector('[class*="animate-spin"]'), undefined, { timeout: 40_000 }).catch(() => undefined);
      await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
      await page.waitForTimeout(1500);
    };
    await page.goto('/order', { waitUntil: 'domcontentloaded' });
    await settle();
    ok = !page.url().includes('/login');
    if (!ok) block(info, 'redirected to /login after fresh login');
    await page.goto('/lelang', { waitUntil: 'domcontentloaded' });
    await settle();
    if (!auth) block(info, 'no Authorization header observed from the page; cannot read lists');

    const getPage = (p: string) =>
      page.evaluate(async ({ url, a }) => {
        const r = await fetch(url, { method: 'GET', headers: { authorization: a }, credentials: 'include' });
        return { status: r.status, json: await r.json().catch(() => null) };
      }, { url: `${apiOrigin}${p}`, a: auth! });

    async function readAll(base: string, extra: string, fields: string[] | null | ((o: Record<string, any>) => Record<string, unknown>)) {
      const rows: Array<Record<string, unknown>> = [];
      let meta: Record<string, unknown> = {};
      let lastStatus = 0;
      for (let pg = 1; pg <= 200; pg++) {
        const res = await getPage(`${base}?${extra}page=${pg}&limit=100`);
        lastStatus = res.status;
        if (res.status !== 200 || !res.json) break;
        const j = res.json as { data?: unknown[]; meta?: Record<string, unknown> };
        meta = j.meta ?? {};
        for (const it of j.data ?? []) rows.push(typeof fields === 'function' ? fields(it as Record<string, any>) : fields ? pick(it as Record<string, unknown>, fields) : scalars(it as Record<string, unknown>));
        const totalPage = Number(meta.totalPage ?? 0);
        if (!totalPage || pg >= totalPage || !(j.data ?? []).length) break;
        await page.waitForTimeout(150);
      }
      return { rows, meta, lastStatus };
    }

    const orders = await readAll('/api/order', '', ORDER_FIELDS);
    const lelang = await readAll('/api/lelang', lelangTab ? `tab=${encodeURIComponent(lelangTab)}&` : '', null);
    // added 2026-11-19: all migrated invoices (/monitoring-invoice, no menu entry) and penugasan tracking rows
    const invoices = await readAll('/api/monitoring-invoice', '', ['id', 'scope', 'nomorInvoice', 'orderId', 'orderCode', 'serviceType', 'namaCustomer', 'status', 'tanggalInvoice']);
    const penRaw = await readAll('/api/penugasan-tracking', '', (r) => ({ id: r.id, penugasanId: r.penugasanId, orderCode: r.order?.orderCode ?? null, status: r.status }));
    const penRows = penRaw.rows as Array<{ id: unknown; penugasanId: unknown; orderCode: unknown; status: unknown }>;

    fs.mkdirSync(OUT, { recursive: true, mode: 0o700 });
    const write = (n: string, v: unknown) => {
      const f = path.join(OUT, n);
      fs.writeFileSync(f, JSON.stringify(v));
      fs.chmodSync(f, 0o600);
    };
    write('v2-orders.json', orders.rows);
    write('v2-lelang.json', lelang.rows);
    write('v2-invoices.json', invoices.rows);
    write('v2-penugasan.json', penRows);
    const penIds = new Map<string, string>();
    for (const r of penRows) if (r.penugasanId) penIds.set(String(r.penugasanId), String(r.orderCode ?? ''));
    const penBySource = { DARAT: [...penIds.values()].filter((c) => c.startsWith('ORDD')).length, LAUT: [...penIds.values()].filter((c) => c.startsWith('ORDL')).length };
    const summary = {
      extractedAt: new Date().toISOString(),
      source: 'GET /api/order, /api/lelang, /api/monitoring-invoice, /api/penugasan-tracking (admin, paginated, limit=100)',
      order: { rows: orders.rows.length, metaTotalData: orders.meta.totalData ?? null, lastStatus: orders.lastStatus, bySource: countBy(orders.rows, 'legacySource'), byStatus: countBy(orders.rows, 'status'), ...dupes(orders.rows) },
      lelang: { tab: lelangTab, rows: lelang.rows.length, metaTotalData: lelang.meta.totalData ?? null, metaKeys: Object.keys(lelang.meta), lastStatus: lelang.lastStatus, bySource: countBy(lelang.rows, 'legacySource'), byStatus: countBy(lelang.rows, 'status'), ...dupes(lelang.rows) },
      invoice: { rows: invoices.rows.length, metaTotalData: invoices.meta.totalData ?? null, lastStatus: invoices.lastStatus, byStatus: countBy(invoices.rows, 'status'), byServiceType: countBy(invoices.rows, 'serviceType') },
      penugasan: { trackingRows: penRows.length, metaTotalData: penRaw.meta.totalData ?? null, lastStatus: penRaw.lastStatus, distinctPenugasanId: penIds.size, bySource: penBySource, rowsWithoutPenugasanId: penRows.filter((r) => !r.penugasanId).length },
    };
    write('v2-summary.json', summary);
    await info.attach(ATT.discovery, { body: JSON.stringify(summary, null, 2), contentType: 'application/json' });
    await session.close();
    declareStatus(info, 'PASSED', `Extracted ${orders.rows.length} order(s), ${lelang.rows.length} lelang row(s), ${invoices.rows.length} invoice(s), ${penRows.length} penugasan tracking row(s) (${penIds.size} penugasan) from V2 (GET). Counts only; not yet compared with legacy.`);
  });
});
