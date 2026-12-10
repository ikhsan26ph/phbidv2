import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { addFinding, block, declareStatus, notExecuted, tagTest } from '../../src/fixtures/status';
import { getRoleCredentials } from '../../src/config/env';
import { ATT } from '../../src/reporting/annotations';
import { compareFields, parseLegacy, parseV2, type Comparison, type CompareResult, type Fields } from '../../src/reconciliation/detail-compare';
import { loadOrgMapping, summarise, writeDetailWorkbook } from '../../src/reconciliation/detail-compare-report';

/**
 * DETAIL-COMPARE-<system> (user request 2026-11-23): for N orders per legacy status (default 5), open the legacy
 * order detail page and the V2 order detail page (GET only; legacy collapsed panels are shown client-side) and
 * compare the fields field by field. Runs only with DETAIL_COMPARE=1 (≈ 2 page loads per order).
 * Output (git-ignored, business data): data/extracts/detail-compare-<system>.json and perbandingan-detail-order.xlsx.
 */
type Row = Record<string, any>;
const DIR = path.resolve(__dirname, '..', '..', 'data', 'extracts');
const rd = (n: string): Row[] => JSON.parse(fs.readFileSync(path.join(DIR, n), 'utf8'));
const N = Number(process.env.DETAIL_SAMPLE ?? 5);

const CFG: Record<LegacySystem, { file: string; statusKey: string; key: (r: Row) => string; enc: (r: Row) => string; detail: string; src: string }> = {
  laut: { file: 'legacy-laut-order.json', statusKey: 'Status', key: (r) => String(r.ID), enc: (r) => String(r.ID2), detail: '/order/orderdetail/', src: 'LAUT' },
  darat: { file: 'legacy-darat-order.json', statusKey: 'status_order', key: (r) => String(r.decryptedID), enc: (r) => String(r.ID), detail: '/orderlist/orderdetail/', src: 'DARAT' },
};

async function v2Barang(page: Page) {
  return page.evaluate(() => {
    const out = { nama: [] as string[], kemasan: [] as string[], berat: [] as string[] };
    for (const t of Array.from(document.querySelectorAll('table'))) {
      const heads = Array.from(t.querySelectorAll('th')).map((x) => (x as HTMLElement).innerText.split('\n').map((y) => y.trim()).filter(Boolean));
      const col = (label: string) => { const i = heads.findIndex((h) => h.includes(label)); return i < 0 ? null : { i, sub: heads[i].indexOf(label), n: heads[i].length }; };
      const want = { nama: col('Nama Barang'), kemasan: col('Kemasan'), berat: col('Berat') };
      if (!want.nama) continue;
      for (const tr of Array.from(t.querySelectorAll('tbody tr'))) {
        const cells = Array.from(tr.querySelectorAll('td')) as HTMLElement[];
        for (const k of ['nama', 'kemasan', 'berat'] as const) {
          const c = want[k];
          if (!c || !cells[c.i]) continue;
          const lines = cells[c.i].innerText.split('\n').map((y) => y.trim()).filter(Boolean);
          out[k].push((lines.length === c.n ? lines[c.sub] : lines.join(' ')) ?? '');
        }
      }
    }
    return out;
  });
}

const results: Record<string, unknown> = {};

for (const sys of ['laut', 'darat'] as LegacySystem[]) {
  test(`DETAIL-COMPARE-${sys} detail order legacy vs V2 (${N} per status)`, async ({ browser }, info) => {
    tagTest(info, `DETAIL-COMPARE-${sys}`, { module: `Migrasi / Detail order ${sys}`, layers: ['UI'], roles: ['platform_admin'] });
    test.setTimeout(3 * 60 * 60_000);
    if (process.env.DETAIL_COMPARE !== '1') notExecuted(info, 'set DETAIL_COMPARE=1 to run (2 page loads per sampled order)');
    const c = CFG[sys];
    const creds = getRoleCredentials('platform_admin');
    if (!creds) block(info, 'no admin credentials');
    const legacyRows = rd(c.file);
    const v2 = new Map(rd('v2-orders.json').filter((o) => o.legacySource === c.src).map((o) => [String(o.legacyId), o]));
    // sample: N per legacy status, spread over the legacy id range, only orders that exist in V2
    const byStatus = new Map<string, Row[]>();
    for (const r of legacyRows) if (v2.has(c.key(r))) (byStatus.get(String(r[c.statusKey])) ?? byStatus.set(String(r[c.statusKey]), []).get(String(r[c.statusKey]))!).push(r);
    const samples: Array<{ status: string; r: Row }> = [];
    for (const [st, rs] of [...byStatus.entries()].sort()) {
      const sorted = rs.sort((a, b) => Number(c.key(a)) - Number(c.key(b)));
      const k = Math.min(N, sorted.length);
      for (let i = 0; i < k; i++) samples.push({ status: st, r: sorted[Math.round((i * (sorted.length - 1)) / Math.max(1, k - 1))] });
    }

    const { context, baseUrl } = await newLegacyContext(browser, sys);
    let v2s: V2Session | undefined;
    const rows: Array<{ status: string; legacyNo: string; orderCode: string; v2Status: string; legacyStatusOnPage: string; comparisons: Comparison[]; legacy: Fields; v2: Fields; error?: string }> = [];
    try {
      const lp = await context.newPage();
      const li = await legacyLogin(lp, sys, baseUrl, creds!);
      if (!li.ok) block(info, `legacy ${sys} login failed (${li.landing})`);
      const o = await openV2Session(browser, 'platform_admin');
      if ('error' in o) block(info, o.error);
      v2s = o as V2Session;
      if (!v2s.loginOk) block(info, `V2 login failed (${v2s.landingPath})`);
      const orgMap = loadOrgMapping(sys);
      for (const { status, r } of samples) {
        const ord = v2.get(c.key(r))!;
        const base = { status, legacyNo: String(r.ID_Order ?? r.nomor_order ?? ''), orderCode: String(ord.orderCode), v2Status: String(ord.status) };
        try {
          await lp.goto(new URL(c.detail + c.enc(r), baseUrl).href, { waitUntil: 'domcontentloaded', timeout: 60_000 });
          await lp.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
          await lp.evaluate(() => document.querySelectorAll('.collapse, .tab-pane, [style*="display: none"]').forEach((e) => { e.classList.add('show', 'active'); (e as HTMLElement).style.display = 'block'; }));
          const lf = parseLegacy(await lp.evaluate(() => document.body.innerText));
          await v2s.page.goto(`/order/${ord.id}`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
          await v2s.page.getByText('Data Barang', { exact: true }).first().waitFor({ timeout: 30_000 }).catch(() => undefined);
          await settle(v2s.page, 1500);
          const vf = parseV2(await v2s.page.evaluate(() => document.body.innerText), await v2Barang(v2s.page));
          rows.push({ ...base, legacyStatusOnPage: (lf['DETAIL ORDER/-/Status'] ?? [''])[0], comparisons: compareFields(lf, vf, sys, orgMap), legacy: lf, v2: vf });
        } catch (e) {
          rows.push({ ...base, legacyStatusOnPage: '', comparisons: [], legacy: {}, v2: {}, error: String(e).slice(0, 200) });
        }
      }
    } finally {
      await context.close();
      await v2s?.close();
    }

    // summaries
    const { perField, perStatusField } = summarise(rows as never);
    const out = { system: sys, generatedAt: new Date().toISOString(), perStatus: N, samples: rows.length, errors: rows.filter((r) => r.error).length, perField, perStatusField, rows };
    fs.writeFileSync(path.join(DIR, `detail-compare-${sys}.json`), JSON.stringify(out, null, 2));
    results[sys] = out;
    await info.attach(ATT.discovery, { body: JSON.stringify({ detailCompare: { system: sys, samples: rows.length, errors: out.errors, perField } }, null, 2), contentType: 'application/json' });

    // finding: fields that are empty in V2 or differ
    const bad = Object.entries(perField).filter(([, v]) => (v.KOSONG_DI_V2 ?? 0) + (v.BEDA ?? 0) > 0);
    if (bad.length) {
      const ex = (field: string, res: CompareResult) => rows.filter((r) => r.comparisons.some((x) => x.field === field && x.result === res)).slice(0, 3).map((r) => { const x = r.comparisons.find((y) => y.field === field)!; return `${r.orderCode}/${r.legacyNo} [${r.status}] legacy "${x.legacy.slice(0, 60)}" V2 "${x.v2.slice(0, 60)}"`; }).join('; ');
      addFinding(info, {
        rootCauseKey: `detail-compare-${sys}`, classification: 'MIGRATION_DIFFERENCE_PENDING',
        title: `Detail order ${sys === 'laut' ? 'Laut' : 'Darat'}: ${bad.length} kolom berbeda atau kosong di V2 dibanding detail order legacy (${rows.length} order, ${N} per status)`,
        expected: 'Isi detail order V2 sama dengan detail order legacy',
        actual: bad.map(([f, v]) => `${f}: kosong di V2 ${v.KOSONG_DI_V2 ?? 0}, beda ${v.BEDA ?? 0}${(v.KOSONG_DI_V2 ?? 0) ? ` (contoh kosong: ${ex(f, 'KOSONG_DI_V2')})` : ''}${(v.BEDA ?? 0) ? ` (contoh beda: ${ex(f, 'BEDA')})` : ''}`).join(' || '),
        references: [`DETAIL-COMPARE-${sys}`, 'RH-07'], source: 'runtime',
        notes: 'Rincian per order dan per status: data/extracts/perbandingan-detail-order.xlsx. Perbandingan teks setelah normalisasi (huruf kecil, tanpa tanda baca); "BEDA" perlu dicek manual; SAMA_PEMETAAN = nama vendor beda tetapi sesuai tabel pemetaan organisasi (data/extracts/vendor-mapping.json, menunggu konfirmasi BA). Legacy dibaca langsung (data terkini), staging = snapshot 20/11/2026.',
      });
    }
    declareStatus(info, 'PASSED', `Perbandingan detail ${rows.length} order (${byStatus.size} status × maks ${N}) selesai; ${out.errors} gagal dibuka. Kolom bermasalah: ${bad.map(([f, v]) => `${f} (kosong ${v.KOSONG_DI_V2 ?? 0}, beda ${v.BEDA ?? 0})`).join('; ') || '-'}. PASSED = perbandingan dijalankan, bukan berarti tidak ada beda.`);
  });
}

test.afterAll(async () => {
  if (!Object.keys(results).length) return;
  // workbook with both systems (re-reads the json files so a single-system run keeps the other system's last result)
  await writeDetailWorkbook();
});
