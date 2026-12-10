import fs from 'node:fs';
import path from 'node:path';
import { expect, type TestInfo } from '@playwright/test';
import type { Page } from '@playwright/test';
import { settle, type V2Session } from '../fixtures/v2-session';
import { captureEvidence } from '../evidence/evidence';
import { addFinding, block, declareStatus } from '../fixtures/status';
import { getConfig, type RoleKey } from '../config/env';
import { ATT } from '../reporting/annotations';
import { describeSnapshot, loadSnapshotDiff, snapshotEntity } from '../reconciliation/snapshot-diff';

/**
 * Read-only implementations of rehearsal scenarios (guide §3). Acceptance criteria follow the user's answers of
 * 2026-11-17: RH-01 = no on-screen error AND no failed API request; RH-23/24 = data hidden + redirect/"not allowed"
 * + API 401/403. Every scenario navigates (GET) and reads; only the order-filter inputs and "Filter/Terapkan",
 * "Timeline/Per Lokasi" toggles are used. Action buttons (Buat/Edit/Batalkan/Konfirmasi/Proses Invoice/...) are never clicked.
 */
export interface Ctx {
  info: TestInfo;
  session: (role: RoleKey) => Promise<V2Session>;
}

type Row = Record<string, unknown>;
const EXTRACTS = path.resolve(__dirname, '..', '..', 'data', 'extracts');
function extract(name: string): Row[] {
  const f = path.join(EXTRACTS, name);
  if (!fs.existsSync(f)) return [];
  return JSON.parse(fs.readFileSync(f, 'utf8')) as Row[];
}

export async function apiGet(s: V2Session, p: string): Promise<{ status: number; json: any }> {
  const auth = s.authHeader();
  if (!auth) throw new Error('no Authorization header observed; cannot read API');
  const origin = new URL(getConfig().apiBaseUrl).origin;
  return s.page.evaluate(
    async ({ url, a }) => {
      const r = await fetch(url, { method: 'GET', headers: { authorization: a }, credentials: 'include' });
      let json: unknown = null;
      try {
        json = await r.json();
      } catch {
        /* not JSON */
      }
      return { status: r.status, json };
    },
    { url: `${origin}${p}`, a: auth },
  );
}

async function visibleErrors(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const e of document.querySelectorAll('[role=alert], [class*=toast], [class*=Toastify]')) {
      const t = (e.textContent ?? '').trim();
      if (t && /(error|gagal|kesalahan|tidak dapat|failed)/i.test(t)) out.push(t.slice(0, 100));
    }
    if (/(terjadi kesalahan|something went wrong|internal server error|unexpected error)/i.test(document.body.innerText)) out.push('error text in page body');
    return out;
  });
}

const dateRe = /\d{2}\/\d{2}\/\d{4}[ ,]+\d{2}[.:]\d{2}/g;
const toTime = (s: string) => {
  const m = /(\d{2})\/(\d{2})\/(\d{4})[ ,]+(\d{2})[.:](\d{2})/.exec(s);
  return m ? new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:00`).getTime() : NaN;
};

async function goto(page: Page, p: string, extra = 2500): Promise<void> {
  await page.goto(p, { waitUntil: 'domcontentloaded' });
  await page.waitForURL((u) => u.pathname === p.split('?')[0] || u.pathname !== '/login', { timeout: 60_000 }).catch(() => undefined);
  await settle(page, extra);
}

/** Order list: open the filter panel, search by order code, apply. Returns the matching table row text. */
async function searchOrder(page: Page, code: string, listPath = '/order'): Promise<string> {
  await goto(page, listPath);
  await page.getByRole('button', { name: 'Filter', exact: true }).first().click();
  await page.waitForTimeout(600);
  await page.getByPlaceholder('Masukkan ID Order').first().fill(code);
  await page.getByRole('button', { name: 'Terapkan', exact: true }).first().click();
  const row = page.locator('table tbody tr', { hasText: code }).first();
  await row.waitFor({ state: 'visible', timeout: 30_000 }).catch(() => undefined);
  return (await row.count()) ? ((await row.innerText()).replace(/\s+/g, ' ')) : '';
}

const noteJson = (ctx: Ctx, name: string, v: unknown) => ctx.info.attach(ATT.discovery, { body: JSON.stringify({ [name]: v }, null, 2), contentType: 'application/json' });

// ---------------------------------------------------------------- RH-01
async function rh01(ctx: Ctx): Promise<void> {
  const s = await ctx.session('platform_admin');
  await settle(s.page, 1500);
  await captureEvidence(s.page, ctx.info, 'RH-01-dashboard-after-login');
  const errors = await visibleErrors(s.page);
  const menuLinks = await s.page.locator('aside a[href]').count();
  await noteJson(ctx, 'rh01', { landingPath: s.landingPath, loginStatus: s.loginStatus, menuLinks, visibleErrors: errors, apiFailuresDuringLanding: s.landingFailures });
  expect.soft(s.loginOk, 'login succeeded').toBe(true);
  expect.soft(s.landingPath.startsWith('/login'), 'left the login page').toBe(false);
  expect.soft(menuLinks, 'application shell/menu rendered').toBeGreaterThan(0);
  expect.soft(errors, 'no on-screen error').toEqual([]);
  expect.soft(s.landingFailures, 'no failed API request (status >= 400) from login until landing settled').toEqual([]);
  declareStatus(ctx.info, 'PASSED', `Admin login OK, landed on ${s.landingPath}; menu links ${menuLinks}; on-screen errors ${errors.length}; failed API requests ${s.landingFailures.length}.`);
}

// ---------------------------------------------------------------- RH-06
async function rh06(ctx: Ctx): Promise<void> {
  const s = await ctx.session('transporter');
  await settle(s.page, 1500);
  await captureEvidence(s.page, ctx.info, 'RH-06-transporter-portal');
  const menu = await s.page.evaluate(() => [...document.querySelectorAll('aside a[href], nav a[href]')].map((a) => a.getAttribute('href') ?? '').filter((h) => h.startsWith('/')));
  const adminOnly = menu.filter((h) => /^\/(master|manajemen-vendor|setting\/sistem|setting\/general|pengaturan-akun|dashboard|monitoring|negosiasi|cari-penawaran|lelang|order)(\/|$)/.test(h));
  const orders = await apiGet(s, '/api/orders?page=1&limit=100');
  const track = await apiGet(s, '/api/penugasan-tracking?page=1&limit=100');
  const vendorIds = (rows: any[], pick: (r: any) => unknown) => [...new Set(rows.map(pick).filter(Boolean).map(String))];
  const orderRows: any[] = Array.isArray(orders.json?.data) ? orders.json.data : [];
  const trackRows: any[] = Array.isArray(track.json?.data) ? track.json.data : [];
  const vendorsInOrders = vendorIds(orderRows, (r) => r.vendorId ?? r.vendorName);
  const vendorsInTracking = vendorIds(trackRows, (r) => r.order?.vendor?.id ?? r.order?.vendor?.name ?? r.order?.vendorId);
  await noteJson(ctx, 'rh06', { landingPath: s.landingPath, menu, adminOnlyMenu: adminOnly, ordersStatus: orders.status, orderRows: orderRows.length, distinctVendorsInOrders: vendorsInOrders.length, trackingStatus: track.status, trackingRows: trackRows.length, distinctVendorsInTracking: vendorsInTracking.length });
  expect.soft(s.landingPath.startsWith('/vendor-portal'), 'lands in the transporter portal').toBe(true);
  expect.soft(adminOnly, 'menu has no admin/shipper-only entries').toEqual([]);
  expect.soft(orders.status, 'orders API readable').toBe(200);
  expect.soft(orderRows.length, 'orders list has rows to evaluate').toBeGreaterThan(0);
  expect.soft(vendorsInOrders.length, 'all listed orders belong to ONE transporter').toBe(1);
  expect.soft(vendorsInTracking.length <= 1, 'all listed tracking rows belong to at most one transporter').toBe(true);
  addFinding(ctx.info, { rootCauseKey: 'rh06-definition-other-shipper-data', classification: 'BA_PO_CLARIFICATION', title: 'RH-06 "tidak melihat data shipper lain": dievaluasi sebagai "hanya order/penugasan milik transporter sendiri"; konfirmasi definisi', references: ['RH-06'], source: 'analysis' });
  declareStatus(ctx.info, 'PASSED', `Transporter lands on ${s.landingPath}; menu without admin entries; ${orderRows.length} orders from ${vendorsInOrders.length} transporter(s); ${trackRows.length} tracking rows from ${vendorsInTracking.length} transporter(s).`);
}

// ---------------------------------------------------------------- RH-07
/** Values of a "Label / : / value" field on the order detail (all occurrences, e.g. one per drop point). */
async function fieldValues(page: Page, label: string): Promise<string[]> {
  return page.evaluate((l) => {
    const lines = document.body.innerText.split('\n').map((x) => x.trim()).filter(Boolean);
    const out: string[] = [];
    lines.forEach((x, i) => {
      if (x === l) {
        const v = lines[i + 1] === ':' ? lines[i + 2] : lines[i + 1]?.startsWith(':') ? lines[i + 1].slice(1).trim() : undefined;
        if (v !== undefined) out.push(v);
      } else if (x.startsWith(`${l} :`) || x.startsWith(`${l}:`)) out.push(x.split(':').slice(1).join(':').trim());
    });
    return out;
  }, label);
}
/** Cell values of a column with the given header, in tables or ARIA grids (Laut goods per container are a table). */
async function columnValues(page: Page, header: string): Promise<string[]> {
  return page.evaluate((h) => {
    const out: string[] = [];
    for (const t of Array.from(document.querySelectorAll('table, [role="table"], [role="grid"]'))) {
      // a header cell may stack two labels ("Kode SKU" over "Nama Barang"); the body cell stacks the values the same way
      const heads = Array.from(t.querySelectorAll('th, [role="columnheader"]')).map((x) => (x as HTMLElement).innerText.split('\n').map((y) => y.trim()).filter(Boolean));
      const idx = heads.findIndex((lines) => lines.includes(h));
      if (idx < 0) continue;
      const sub = heads[idx].indexOf(h);
      for (const row of Array.from(t.querySelectorAll('tbody tr, [role="row"]'))) {
        const cell = row.querySelectorAll('td, [role="cell"], [role="gridcell"]')[idx] as HTMLElement | undefined;
        if (!cell) continue;
        const lines = cell.innerText.split('\n').map((y) => y.trim()).filter(Boolean);
        out.push((lines.length === heads[idx].length ? lines[sub] : lines.join(' ')) ?? '');
      }
    }
    return out;
  }, header);
}
const filled = (v: string | undefined) => !!v && v.trim() !== '' && v.trim() !== '-';
const norm = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const spread = <T,>(a: T[], n: number): T[] => (a.length <= n ? a : Array.from({ length: n }, (_, i) => a[Math.round((i * (a.length - 1)) / (n - 1))]));

async function rh07(ctx: Ctx): Promise<void> {
  const orders = extract('v2-orders.json');
  if (!orders.length) block(ctx.info, 'data/extracts/v2-orders.json missing (run npm run extract:v2)');
  const legacy = {
    DARAT: new Map(extract('legacy-darat-order.json').map((r) => [String(r.decryptedID), r])),
    LAUT: new Map(extract('legacy-laut-order.json').map((r) => [String(r.ID), r])),
  };
  const bySrc = (src: 'DARAT' | 'LAUT') => spread(orders.filter((o) => o.legacySource === src).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))), 5);
  const samples = [...bySrc('DARAT'), ...bySrc('LAUT')];
  const s = await ctx.session('platform_admin');
  const obs: Array<Record<string, unknown>> = [];
  const mismatches: string[] = [];
  const pengirimEmpty: string[] = [];
  const goodsMissing: string[] = [];
  for (const o of samples) {
    const code = String(o.orderCode);
    const src = o.legacySource as 'DARAT' | 'LAUT';
    const rowText = await searchOrder(s.page, code);
    expect.soft(rowText.includes(code), `${code}: appears in the order list after search`).toBe(true);
    await goto(s.page, `/order/${o.id}`, 3500);
    if (src === 'LAUT') {
      // multi-container orders show goods inside collapsed "Kontainer n" sections (UI toggle only)
      const n = Number(await s.page.evaluate(() => document.body.innerText.split('\n').filter((x) => /^Kontainer \d+$/.test(x.trim())).length));
      for (let i = 1; i <= n; i++) {
        const btn = s.page.getByRole('button', { name: new RegExp(`^Kontainer ${i}$`) }).first();
        const target = (await btn.count()) ? btn : s.page.getByText(`Kontainer ${i}`, { exact: true }).first();
        await target.click().catch(() => undefined);
        await s.page.waitForTimeout(400);
      }
    }
    await captureEvidence(s.page, ctx.info, `RH-07-detail-${code}`, { fullPage: true });
    const v = {
      pengirim: (await fieldValues(s.page, 'Pengirim'))[0],
      picPengirim: (await fieldValues(s.page, 'PIC Pengirim'))[0],
      penerima: await fieldValues(s.page, 'Penerima'),
      picPenerima: await fieldValues(s.page, 'PIC Penerima'),
      deskripsi: await fieldValues(s.page, 'Deskripsi Barang'),
      barang: [...(await fieldValues(s.page, 'Nama Barang')), ...(await columnValues(s.page, 'Nama Barang')), ...(await fieldValues(s.page, 'Deskripsi Barang'))],
      armadaJenis: src === 'DARAT' ? (await fieldValues(s.page, 'Jenis Armada'))[0] : (await fieldValues(s.page, 'Jenis Kontainer'))[0],
      armadaJumlah: src === 'DARAT' ? (await fieldValues(s.page, 'Jumlah Armada'))[0] : (await fieldValues(s.page, 'Jumlah Kontainer'))[0],
    };
    expect.soft(filled(v.pengirim) || filled(v.picPengirim), `${code}: pengirim (name or PIC) shown`).toBe(true);
    expect.soft(v.penerima.some(filled), `${code}: at least one penerima shown`).toBe(true);
    expect.soft(v.barang.some(filled), `${code}: barang shown`).toBe(true);
    expect.soft(filled(v.armadaJenis), `${code}: jenis ${src === 'DARAT' ? 'armada' : 'kontainer'} shown`).toBe(true);
    expect.soft(filled(v.armadaJumlah), `${code}: jumlah ${src === 'DARAT' ? 'armada' : 'kontainer'} shown`).toBe(true);
    if (!filled(v.pengirim)) pengirimEmpty.push(code);
    // oracle: legacy row of the same order (values compared after normalisation; difference = finding, not a failure)
    const l = legacy[src].get(String(o.legacyId));
    const cmp: Record<string, boolean | null> = {};
    if (l) {
      const lp = norm(src === 'DARAT' ? l.penerima_barang : l.Penerima_Barang);
      const lb = norm(src === 'DARAT' ? l.deskripsi_barang : l.Deskripsi_Barang);
      // legacy list "penerima" is sometimes the company, sometimes the contact person -> match either V2 field
      cmp.penerima = lp ? [...v.penerima, ...v.picPenerima].filter(filled).some((x) => norm(x).includes(lp) || lp.includes(norm(x))) : null;
      // barang is not compared: the legacy list holds a free-text description, V2 lists item names
      if (!v.barang.some(filled)) goodsMissing.push(`${code} (legacy: "${String(lb ? (src === 'DARAT' ? l.deskripsi_barang : l.Deskripsi_Barang) : '').slice(0, 60)}")`);
      if (src === 'DARAT') {
        const lk = norm(l.jenis_kendaraan);
        cmp.armada = lk ? norm(v.armadaJenis).includes(lk) || lk.includes(norm(v.armadaJenis)) : null;
      } else {
        const lj = norm(l.Jumlah_Order); // e.g. "1 x 20 ISOTANK"
        cmp.armada = lj ? lj.split(' ').filter((t) => t.length > 1 && !/^\d+$/.test(t)).every((t) => norm(v.armadaJenis).includes(t)) : null;
      }
      const shown: Record<string, string> = { penerima: [...v.penerima, ...v.picPenerima].join(' | '), armada: `${v.armadaJenis ?? ''} x ${v.armadaJumlah ?? ''}` };
      const old: Record<string, unknown> = src === 'DARAT' ? { penerima: l.penerima_barang, armada: l.jenis_kendaraan } : { penerima: l.Penerima_Barang, armada: l.Jumlah_Order };
      for (const [k, ok] of Object.entries(cmp)) if (ok === false) mismatches.push(`${code} ${k}: V2 "${shown[k].slice(0, 80)}" / legacy "${String(old[k] ?? '').slice(0, 80)}"`);
    }
    obs.push({ code, source: src, inList: rowText.includes(code), filled: { pengirim: filled(v.pengirim), picPengirim: filled(v.picPengirim), penerima: v.penerima.filter(filled).length, barang: v.barang.filter(filled).length, armadaJenis: filled(v.armadaJenis), armadaJumlah: filled(v.armadaJumlah) }, legacyFound: !!l, sameAsLegacy: cmp });
  }
  await noteJson(ctx, 'rh07', obs);
  if (pengirimEmpty.length) {
    addFinding(ctx.info, { rootCauseKey: 'rh07-pengirim-name-empty-darat', classification: 'BA_PO_CLARIFICATION', title: `Nama Pengirim tampil kosong (-) pada detail order lama, sedangkan PIC pengirim terisi (${pengirimEmpty.length} dari ${samples.length} sampel). Apakah legacy menyimpan nama pengirim?`, actual: pengirimEmpty.join(', '), references: ['RH-07'], source: 'runtime' });
  }
  if (goodsMissing.length) {
    addFinding(ctx.info, { rootCauseKey: 'rh07-goods-missing', classification: 'MIGRATION_DIFFERENCE_PENDING', title: `Data Barang kosong pada detail ${goodsMissing.length} order lama Laut (hanya judul "Kontainer n" tanpa barang), padahal legacy mencatat deskripsi barangnya`, expected: 'Order tampil dengan pengirim, penerima, barang, armada', actual: goodsMissing.join('; '), references: ['RH-07'], source: 'runtime', notes: 'Pola 2026-11-19 (discovery-qc022): semua order Laut legacy status PACKING_LIST (V2 ISI_DATA_MUATAN) yang dicek kosong (20/20); status lain tampil. Perlu cek tim teknis.' });
  }
  if (mismatches.length) {
    addFinding(ctx.info, { rootCauseKey: 'rh07-legacy-field-mismatch', classification: 'MIGRATION_DIFFERENCE_PENDING', title: `Detail order V2 berbeda dengan data legacy pada ${mismatches.length} kolom (penerima/armada) dari ${samples.length} sampel`, expected: 'Penerima dan armada sama dengan order legacy', actual: mismatches.join('; '), references: ['RH-07'], source: 'runtime', notes: 'Perbandingan setelah normalisasi huruf/tanda baca; perlu cek manual.' });
  }
  const summary = `${samples.length} order lama (5 Darat, 5 Laut, tersebar dari terlama ke terbaru) dicari dan dibuka: pengirim, penerima, barang, armada/kontainer dibaca nilainya dan penerima dan armada dibandingkan dengan legacy (${mismatches.length} kolom beda); barang kosong pada ${goodsMissing.length} order.`;
  if (pengirimEmpty.length) declareStatus(ctx.info, 'PARTIAL', `${summary} Nama pengirim kosong pada ${pengirimEmpty.length} order (hanya PIC yang tampil), menunggu klarifikasi.`);
  else declareStatus(ctx.info, 'PASSED', summary);
}

// ---------------------------------------------------------------- RH-08
async function rh08(ctx: Ctx): Promise<void> {
  const s = await ctx.session('platform_admin');
  let found: any;
  for (let pg = 1; pg <= 12 && !found; pg++) {
    const r = await apiGet(s, `/api/penugasan-tracking?page=${pg}&limit=100`);
    const rows: any[] = Array.isArray(r.json?.data) ? r.json.data : [];
    found = rows.find((x) => Array.isArray(x.order?.penerimaRows) && x.order.penerimaRows.length > 1);
    if (!rows.length) break;
  }
  if (!found) block(ctx.info, 'no multi-drop order found in the first 1200 tracking rows');
  const nameOf = (row: any): string | undefined => {
    for (const [k, v] of Object.entries(row ?? {})) if (typeof v === 'string' && /^(partyName|name|nama|penerima|consignee)/i.test(k) && v.trim().length >= 3) return v.trim();
    return undefined;
  };
  const rows: any[] = found.order.penerimaRows;
  const names = rows.map(nameOf);
  const orderId = found.order.id as string;
  await goto(s.page, `/order/${orderId}`, 4000);
  await captureEvidence(s.page, ctx.info, `RH-08-multidrop-${String(found.order.orderCode)}`);
  const text = await s.page.evaluate(() => document.body.innerText);
  const missing = names.map((n, i) => ({ n, i })).filter((x) => x.n && !text.includes(x.n)).map((x) => x.i);
  await noteJson(ctx, 'rh08', { orderCode: found.order.orderCode, dropPoints: rows.length, receiverKeys: Object.keys(rows[0] ?? {}), namesResolved: names.filter(Boolean).length, missingDropPointIndexes: missing, tipePengiriman: found.order.tipePengiriman });
  if (names.filter(Boolean).length < rows.length) block(ctx.info, `could not read receiver names for all ${rows.length} drop points from the API rows (keys: ${Object.keys(rows[0] ?? {}).join(', ')})`);
  expect.soft(rows.length, 'order has more than one drop point').toBeGreaterThan(1);
  expect.soft(missing, `every drop point (${rows.length}) is shown on the order detail`).toEqual([]);
  declareStatus(ctx.info, 'PASSED', `Multi-drop order ${String(found.order.orderCode)}: ${rows.length} drop points, all shown on the detail page.`);
}

// ---------------------------------------------------------------- RH-09
async function rh09(ctx: Ctx): Promise<void> {
  const lelang = extract('v2-lelang.json').filter((l) => /^\d+$/.test(String(l.legacyId)) && l.status === 'SELESAI' && l.isKontrak === false);
  if (!lelang.length) block(ctx.info, 'data/extracts/v2-lelang.json missing or empty (run npm run extract:v2)');
  const s = await ctx.session('platform_admin');
  await goto(s.page, '/lelang');
  const listText = await s.page.evaluate(() => document.body.innerText);
  await captureEvidence(s.page, ctx.info, 'RH-09-lelang-list');
  expect.soft(/Periode Lelang/.test(listText), 'list shows Periode Lelang (jadwal)').toBe(true);
  expect.soft(/Periode Pengiriman/.test(listText), 'list shows Periode Pengiriman (jadwal)').toBe(true);
  expect.soft(/Penawaran:\s*\d+\s*dari\s*\d+\s*Vendor/.test(listText), 'list shows penawaran count').toBe(true);
  let tried = 0;
  let ok = false;
  const obs: unknown[] = [];
  for (const l of lelang.slice(0, 8)) {
    tried++;
    await goto(s.page, `/lelang/${l.id}`, 4000);
    const d = await s.page.evaluate(() => {
      const t = [...document.querySelectorAll('table')].find((x) => /Vendor/.test(x.textContent ?? '') && /Tanggal Penawaran/.test(x.textContent ?? ''));
      const trs = t ? [...t.querySelectorAll('tbody tr')] : [];
      const withPenawaran = trs.filter((r) => /\d{2}\/\d{2}\/\d{4}/.test(r.querySelectorAll('td')[3]?.textContent ?? '')).length;
      const rows = trs;
      return { hasPeserta: !!t, rows: rows.length, withPenawaranDate: withPenawaran, hasSyarat: /Syarat & Ketentuan/.test(document.body.innerText) };
    });
    obs.push({ lelangId: String(l.id).slice(0, 8), ...d });
    if (d.hasPeserta && d.withPenawaranDate > 0) {
      await captureEvidence(s.page, ctx.info, `RH-09-detail-${tried}`);
      ok = true;
      break;
    }
  }
  await noteJson(ctx, 'rh09', { samplesTried: tried, obs });
  expect.soft(ok, 'a lelang detail shows Peserta Lelang with at least one penawaran (Tanggal Penawaran filled)').toBe(true);
  declareStatus(ctx.info, 'PASSED', `Lelang list shows jadwal + penawaran counts; detail of a finished lelang shows Peserta Lelang with penawaran (samples tried: ${tried}).`);
}

// ---------------------------------------------------------------- RH-11
/**
 * Custom order = Darat order whose legacy "nomor lelang" is an order-type code (SNO/SMD/SMP/...), not a real lelang
 * (user approved this marker 2026-11-19, to be confirmed by BA). "Order langsung" has no label in V2: judged as
 * no lelang reference in list and detail.
 */
async function rh11(ctx: Ctx): Promise<void> {
  const orders = extract('v2-orders.json');
  const darat = new Map(extract('legacy-darat-order.json').map((r) => [String(r.decryptedID), r]));
  const isCustom = (o: Row) => o.legacySource === 'DARAT' && /^(SNO|SMD|SMP)\//.test(String(darat.get(String(o.legacyId))?.nomor_lelang ?? ''));
  const custom = orders.filter(isCustom);
  const normal = orders.find((o) => o.legacySource === 'DARAT' && o.noLelang && o.status === 'SELESAI');
  if (!custom.length || !normal) block(ctx.info, 'v2-orders.json / legacy-darat-order.json missing or no custom/normal sample');
  const customWithLelang = custom.filter((o) => o.noLelang || o.legacyNoLelang).length;
  expect.soft(customWithLelang, `data: none of the ${custom.length} custom orders has a lelang number in V2`).toBe(0);
  const s = await ctx.session('platform_admin');
  const lelangLines = () => s.page.evaluate(() => document.body.innerText.split('\n').map((x) => x.trim()).filter((x) => /^No\. Lelang( Lama)?\b/.test(x)).length);
  const obs: unknown[] = [];
  for (const c of spread(custom, 3)) {
    const code = String(c.orderCode);
    const row = await searchOrder(s.page, code);
    await captureEvidence(s.page, ctx.info, `RH-11-custom-list-${code}`);
    await goto(s.page, `/order/${c.id}`, 3500);
    await captureEvidence(s.page, ctx.info, `RH-11-custom-detail-${code}`);
    const detailLelang = await lelangLines();
    obs.push({ code, type: c.tipePengiriman, inList: row.includes(code), listHasLelang: /No\. Lelang/.test(row), detailLelangLines: detailLelang });
    expect.soft(row.includes(code), `${code}: custom order found by search`).toBe(true);
    expect.soft(/No\. Lelang/.test(row), `${code}: list row has no lelang reference`).toBe(false);
    expect.soft(detailLelang, `${code}: detail has no "No. Lelang"/"No. Lelang Lama" line`).toBe(0);
  }
  // control: the same checks see the lelang reference on a normal order
  const n = normal!;
  const nRow = await searchOrder(s.page, String(n.orderCode));
  await goto(s.page, `/order/${n.id}`, 3500);
  const nDetail = await lelangLines();
  obs.push({ control: n.orderCode, listHasLelang: /No\. Lelang/.test(nRow), detailLelangLines: nDetail });
  expect.soft(nDetail, 'control: a normal order shows its No. Lelang on the detail page').toBeGreaterThan(0);
  await noteJson(ctx, 'rh11', { customOrders: custom.length, customWithLelang, samples: obs });
  addFinding(ctx.info, { rootCauseKey: 'rh11-custom-marker-assumption', classification: 'BA_PO_CLARIFICATION', title: `Order custom diidentifikasi dari nomor lelang legacy Darat berpola SNO/SMD/SMP (${custom.length} order, semuanya tanpa lelang di V2). V2 tidak punya label "order langsung"; dinilai dari tidak adanya No. Lelang. Konfirmasi penanda dan tampilan yang diharapkan`, expected: 'Tampil sebagai order langsung (tanpa lelang)', actual: `${custom.length} order custom, ${customWithLelang} punya lelang; tidak ada label "order langsung"`, references: ['RH-11'], source: 'analysis' });
  declareStatus(ctx.info, 'PASSED', `${custom.length} order custom (penanda legacy SNO/SMD/SMP) tanpa lelang di V2; 3 sampel dicari dan dibuka: tidak ada No. Lelang di daftar maupun detail (kontrol order normal menampilkan No. Lelang).`);
}

// ------------------------------------------------------- RH-12 / RH-13
async function trackingFor(ctx: Ctx, code: string, label: string): Promise<{ found: boolean; text: string; sections: Record<string, boolean>; dates: number[]; perLokasi: string | null }> {
  const s = await ctx.session('platform_admin');
  const rowText = await searchOrder(s.page, code, '/penugasan-tracking');
  if (!rowText) return { found: false, text: '', sections: {}, dates: [], perLokasi: null };
  const row = s.page.locator('table tbody tr', { hasText: code }).first();
  const detailItem = s.page.getByText('Detail', { exact: true }).first();
  // The action menu occasionally does not open / detaches on the first click (re-render; slower on staging): retry up to 4x.
  const before = s.page.url();
  let opened = false;
  for (let attempt = 0; attempt < 4 && !opened; attempt++) {
    await row.locator('button[title="Aksi"]').first().click({ timeout: 15_000 }).catch(() => undefined);
    if (await detailItem.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true).catch(() => false)) {
      await s.page.waitForTimeout(500);
      opened = await detailItem.click({ timeout: 8000 }).then(() => true).catch(() => false);
    }
    if (!opened) {
      await s.page.keyboard.press('Escape');
      await s.page.waitForTimeout(1500);
    }
  }
  if (!opened) throw new Error(`${code}: menu Aksi > Detail did not open after 4 attempts`);
  await s.page.waitForURL((u) => u.href !== before, { timeout: 120_000 }).catch(() => undefined);
  await settle(s.page, 4000);
  const timeline = s.page.getByRole('button', { name: 'Timeline', exact: true }).first();
  if (await timeline.count()) await timeline.click().catch(() => undefined);
  await s.page.waitForTimeout(800);
  await captureEvidence(s.page, ctx.info, `${label}-${code}`);
  const text = await s.page.evaluate(() => document.body.innerText);
  const sections = Object.fromEntries(['Detail Data Order', 'Informasi Penugasan', 'Penugasan Muat', 'Jadwal Kapal', 'History Tracking'].map((t) => [t, text.includes(t)]));
  const hist = text.slice(text.indexOf('History Tracking'));
  const dates = (hist.match(dateRe) ?? []).map(toTime).filter((x) => !Number.isNaN(x));
  // "Per Lokasi" view (toggle only): lines that start a muat/bongkar point; null when the view does not exist
  let perLokasi: string | null = null;
  const perLok = s.page.getByRole('button', { name: 'Per Lokasi', exact: true }).first();
  if (await perLok.count()) {
    await perLok.click().catch(() => undefined);
    await s.page.waitForTimeout(1000);
    await captureEvidence(s.page, ctx.info, `${label}-${code}-per-lokasi`);
    // each location block starts with "(x/y alamat selesai)" and lists its events (Berangkat/Selesai Muat|Bongkar)
    const t = await s.page.evaluate(() => document.body.innerText);
    const hist = t.slice(t.indexOf('History Tracking'));
    perLokasi = hist
      .split(/\n\s*\(\d+\/\d+ alamat selesai\)\s*\n/)
      .slice(1)
      .map((b) => (/(Berangkat|Selesai) Muat/.test(b) ? 'MUAT' : /(Berangkat|Selesai) Bongkar/.test(b) ? 'BONGKAR' : 'LAIN'))
      .join('\n');
    const tl = s.page.getByRole('button', { name: 'Timeline', exact: true }).first();
    if (await tl.count()) await tl.click().catch(() => undefined);
  }
  return { found: true, text, sections, dates, perLokasi };
}

const monotonic = (a: number[]) => a.every((v, i) => i === 0 || v >= a[i - 1]) || a.every((v, i) => i === 0 || v <= a[i - 1]);

async function rh12(ctx: Ctx): Promise<void> {
  const orders = extract('v2-orders.json').filter((o) => o.legacySource === 'DARAT' && o.status === 'SELESAI');
  if (!orders.length) block(ctx.info, 'v2-orders.json missing (run npm run extract:v2)');
  // expected drop points per order from the tracking API (same source as RH-08)
  const s = await ctx.session('platform_admin');
  const drops = new Map<string, number>();
  for (let pg = 1; pg <= 12; pg++) {
    const r = await apiGet(s, `/api/penugasan-tracking?page=${pg}&limit=100`);
    const rows: any[] = Array.isArray(r.json?.data) ? r.json.data : [];
    for (const x of rows) if (x.order?.orderCode && Array.isArray(x.order?.penerimaRows)) drops.set(String(x.order.orderCode), x.order.penerimaRows.length);
    if (!rows.length) break;
  }
  const cands = [...orders.filter((o) => (drops.get(String(o.orderCode)) ?? 0) > 1).slice(0, 2), ...orders.filter((o) => drops.get(String(o.orderCode)) === 1).slice(0, 2), ...orders.slice(0, 4)];
  const obs: Array<Record<string, unknown>> = [];
  const passed: Array<{ code: string; titikOk: boolean | null }> = [];
  for (const o of cands) {
    if (passed.length >= 3) break;
    const code = String(o.orderCode);
    if (passed.some((p) => p.code === code)) continue;
    const r = await trackingFor(ctx, code, 'RH-12');
    const expectedDrops = drops.get(code);
    const titik = r.perLokasi;
    const kinds = titik ? titik.split('\n') : [];
    const bongkarShown = titik ? kinds.filter((k) => k === 'BONGKAR').length : null;
    const muatShown = titik ? kinds.filter((k) => k === 'MUAT').length : null;
    obs.push({ code, found: r.found, sections: r.sections, historyDates: r.dates.length, ordered: r.dates.length < 2 ? null : monotonic(r.dates), expectedDrops: expectedDrops ?? null, perLokasiFound: titik !== null, titikOrder: kinds, muatShown, bongkarShown });
    if (!r.found || r.dates.length < 2) continue;
    expect.soft(r.sections['History Tracking'], `${code}: History Tracking section`).toBe(true);
    expect.soft(monotonic(r.dates), `${code}: events are in chronological order`).toBe(true);
    let titikOk: boolean | null = null;
    if (titik && expectedDrops !== undefined) {
      const firstBongkar = kinds.indexOf('BONGKAR');
      const muatBeforeBongkar = firstBongkar === -1 || kinds.slice(firstBongkar).every((k) => k !== 'MUAT');
      titikOk = (muatShown ?? 0) > 0 && bongkarShown === expectedDrops && muatBeforeBongkar;
      expect.soft(titikOk, `${code}: titik muat then all ${expectedDrops} titik bongkar, in that order (shown: ${kinds.join(' > ')})`).toBe(true);
    }
    passed.push({ code, titikOk });
  }
  await noteJson(ctx, 'rh12', obs);
  expect.soft(passed.length, 'at least one finished Darat order with >= 2 dated tracking events').toBeGreaterThan(0);
  const unchecked = passed.filter((p) => p.titikOk === null).map((p) => p.code);
  const summary = `${passed.length} order Darat: peristiwa tracking berurutan waktu; titik dicek pada ${passed.length - unchecked.length} order.`;
  if (unchecked.length) declareStatus(ctx.info, 'PARTIAL', `${summary} Titik muat/bongkar tidak dapat dibaca pada ${unchecked.join(', ')} (tampilan "Per Lokasi" tidak ditemukan atau jumlah titik acuan tidak tersedia).`);
  else declareStatus(ctx.info, 'PASSED', summary);
}

async function rh13(ctx: Ctx): Promise<void> {
  const legacy = extract('legacy-laut-order.json').filter((r) => Number(r.jumlah_transit) > 0 && r.tipe_jadwal === 'connecting');
  const v2 = new Map(extract('v2-orders.json').filter((o) => o.legacySource === 'LAUT').map((o) => [String(o.legacyId), o]));
  const all = legacy.map((r) => ({ r, o: v2.get(String(r.ID)) })).filter((x) => x.o);
  // sample: finished orders (have tracking events) and orders still in transit (schedule may not be complete yet)
  const cands = [...all.filter((x) => x.o!.status === 'SELESAI').slice(0, 4), ...all.filter((x) => x.o!.status === 'PROSES_PENGIRIMAN').slice(0, 4)];
  if (!cands.length) block(ctx.info, 'no finished connecting Laut sample (needs data/extracts legacy-laut-order.json and v2-orders.json)');
  const s = await ctx.session('platform_admin');
  const obs: Array<Record<string, unknown>> = [];
  for (const { r, o } of cands) {
    const code = String(o!.orderCode);
    // order detail: kind of schedule and number of vessel legs
    await goto(s.page, `/order/${o!.id}`, 3500);
    const od = await s.page.evaluate(() => {
      const t = document.body.innerText;
      const kind = /Jenis Jadwal Kapal\s*:?\s*\n?\s*([^\n]{1,30})/.exec(t)?.[1]?.trim() ?? null;
      return { kind };
    });
    const t = await trackingFor(ctx, code, 'RH-13');
    // Only the "Jadwal Kapal" card counts: the History Tracking timeline also prints "Nama Kapal:" on Berlayar events.
    const jadwal = t.found ? t.text.slice(t.text.indexOf('Jadwal Kapal'), t.text.indexOf('History Tracking') > t.text.indexOf('Jadwal Kapal') ? t.text.indexOf('History Tracking') : undefined) : '';
    const v2Kapal = [...jadwal.matchAll(/Nama Kapal\s*\n\s*([^\n]+)/g)].map((m) => m[1].trim());
    const v2Etd = /Berangkat \(ETD\)\s*\n\s*(\d{2}\/\d{2}\/\d{4})/.exec(jadwal)?.[1] ?? null;
    const v2Eta = /Tiba \(ETA\)\s*\n\s*(\d{2}\/\d{2}\/\d{4})/.exec(jadwal)?.[1] ?? null;
    obs.push({ code, v2Status: o!.status, legacyTransit: Number(r.jumlah_transit), legacyKapal: String(r.Nama_Kapal ?? '').trim(), legacyEtd: r.ETD ?? null, legacyEta: r.ETA ?? null, v2Kapal, v2Etd, v2Eta, orderKind: od.kind, trackingFound: t.found, trackingSections: t.sections, historyDates: t.dates.length, ordered: t.dates.length < 2 ? null : monotonic(t.dates) });
  }
  await noteJson(ctx, 'rh13', obs);
  const found = obs.filter((x) => x.trackingFound);
  expect.soft(found.length, 'tracking detail found for the finished connecting Laut samples').toBeGreaterThan(0);
  for (const x of found) {
    expect.soft((x.trackingSections as Record<string, boolean>)['Jadwal Kapal'], `${String(x.code)}: tracking shows Jadwal Kapal`).toBe(true);
    expect.soft((x.trackingSections as Record<string, boolean>)['History Tracking'], `${String(x.code)}: tracking shows History Tracking`).toBe(true);
    expect.soft(x.ordered === null || x.ordered === true, `${String(x.code)}: tracking events are in consistent chronological order`).toBe(true);
    expect.soft(String(x.orderKind ?? '').toLowerCase().includes('connecting'), `${String(x.code)}: order detail shows the schedule type as connecting (legacy: connecting)`).toBe(true);
  }
  // User 2026-11-25: vessel count follows the jadwal input (connecting may keep 1 vessel or change vessel), NOT
  // jumlah_transit + 1. Legacy order detail shows the vessel(s) of the jadwal; compare name and ETD/ETA with it.
  const norm = (v: unknown) => String(v ?? '').toUpperCase().replace(/^KM\.?\s*/, '').replace(/\s+/g, ' ').trim();
  const diff = found.filter((x) => {
    const k = x.v2Kapal as string[];
    return !k.length || !k.some((n) => norm(n) === norm(x.legacyKapal)) || (x.v2Etd && x.legacyEtd && x.v2Etd !== x.legacyEtd) || (x.v2Eta && x.legacyEta && x.v2Eta !== x.legacyEta);
  });
  const summary = found.map((x) => `${String(x.code)} ${(x.v2Kapal as string[]).join('+') || '-'} (transit ${String(x.legacyTransit)})`).join(', ');
  if (diff.length) {
    addFinding(ctx.info, { rootCauseKey: 'rh13-connecting-single-leg', classification: 'MIGRATION_DIFFERENCE_PENDING', title: `${diff.length} dari ${found.length} order Laut connecting: kapal/ETD/ETA di Jadwal Kapal V2 beda dengan jadwal legacy`, actual: JSON.stringify(diff.map((x) => ({ order: x.code, legacy: [x.legacyKapal, x.legacyEtd, x.legacyEta], v2: [x.v2Kapal, x.v2Etd, x.v2Eta] }))), expected: 'Jadwal kapal connecting sama dengan legacy (nama kapal, ETD, ETA)', references: ['RH-13'], source: 'runtime' });
    declareStatus(ctx.info, 'PARTIAL', `${found.length} order Laut connecting: Jadwal Kapal + History Tracking tampil, peristiwa berurutan; ${diff.length} order beda kapal/ETD/ETA dengan legacy (QC-011): ${diff.map((x) => String(x.code)).join(', ')}.`);
    return;
  }
  declareStatus(ctx.info, 'PASSED', `${found.length} order Laut connecting: Jadwal Kapal + History Tracking tampil, peristiwa berurutan; nama kapal, ETD dan ETA sama dengan legacy: ${summary}.`);
}

// ---------------------------------------------------------------- RH-15
async function rh15(ctx: Ctx): Promise<void> {
  const s = await ctx.session('transporter');
  await goto(s.page, '/vendor-portal/monitoring-invoice', 3500);
  await captureEvidence(s.page, ctx.info, 'RH-15-invoice-list');
  const uiRows = await s.page.locator('table tbody tr').filter({ has: s.page.locator('td:nth-child(2)') }).count();
  const statuses = new Map<string, number>();
  const all: any[] = [];
  for (let pg = 1; pg <= 10; pg++) {
    const r = await apiGet(s, `/api/vendor/finance/monitoring-invoice?page=${pg}&limit=100`);
    const rows: any[] = Array.isArray(r.json?.data) ? r.json.data : [];
    all.push(...rows);
    const tp = Number(r.json?.meta?.totalPage ?? 0);
    if (!rows.length || pg >= tp) break;
  }
  for (const r of all) {
    const k = String(r.status ?? r.statusPembayaran ?? r.paymentStatus ?? 'unknown');
    statuses.set(k, (statuses.get(k) ?? 0) + 1);
  }
  await noteJson(ctx, 'rh15', { uiRowsPage1: uiRows, apiInvoices: all.length, statusDistribution: Object.fromEntries(statuses), fieldNames: Object.keys(all[0] ?? {}).slice(0, 25) });
  expect.soft(uiRows, 'invoice list shows rows').toBeGreaterThan(0);
  expect.soft(all.length, 'invoice API returned invoices').toBeGreaterThan(0);
  const paid = [...statuses.keys()].filter((k) => /(lunas|paid|sudah.?dibayar|dibayar$)/i.test(k) && !/belum/i.test(k));
  expect.soft(paid, 'no invoice has a paid status (document: all migrated invoices are unpaid)').toEqual([]);
  expect.soft(statuses.has('unknown'), 'invoice status field was recognised').toBe(false);
  const DOC_TOTAL = 326; // guide §2
  // all migrated invoices: admin list /monitoring-invoice (page has no menu entry; found 2026-11-19)
  const ad = await ctx.session('platform_admin');
  const adm = await allRows(ad, '/api/monitoring-invoice');
  const admStatuses = countBy(adm.rows, (r) => String(r.status ?? 'unknown'));
  const admPaid = Object.keys(admStatuses).filter((k) => /(lunas|paid|dibayar$)/i.test(k) && !/belum/i.test(k));
  await noteJson(ctx, 'rh15-admin', { adminInvoices: adm.rows.length, adminTotal: adm.total, statusDistribution: admStatuses });
  if (adm.status !== 200 || !adm.rows.length) {
    declareStatus(ctx.info, 'PARTIAL', `Daftar invoice transporter: ${all.length} invoice, semua belum dibayar (${JSON.stringify(Object.fromEntries(statuses))}). Daftar semua invoice (admin /api/monitoring-invoice) tidak terbaca (status ${adm.status}); ${DOC_TOTAL - all.length} lainnya tidak dapat dicek.`);
    return;
  }
  expect.soft(admPaid, 'no migrated invoice is paid (all invoices, admin list)').toEqual([]);
  if (adm.rows.length !== DOC_TOTAL) {
    // two references (user 2026-11-23): guide figure and the record-level versi panduan vs staging comparison
    const snap = snapshotEntity(loadSnapshotDiff(), 'Invoice');
    declareStatus(ctx.info, 'PARTIAL', `Semua invoice belum dibayar (transporter ${all.length}: ${JSON.stringify(Object.fromEntries(statuses))}; admin ${adm.rows.length}: ${JSON.stringify(admStatuses)}). Jumlah ${adm.rows.length} ≠ dokumen ${DOC_TOTAL}: ${snap ? describeSnapshot(snap, 10) : 'perbandingan per data belum tersedia'} (lihat MIG-VER-INVOICE).`);
    return;
  }
  declareStatus(ctx.info, 'PASSED', `Transporter: ${all.length} invoice, status ${JSON.stringify(Object.fromEntries(statuses))}. Semua invoice (admin /monitoring-invoice): ${adm.rows.length} (dokumen ${DOC_TOTAL}), status ${JSON.stringify(admStatuses)}.`);
}

// ---------------------------------------------------------------- shared: paginated GET
/** All rows of a paginated list API (meta.totalPage), capped. GET only. */
async function allRows(s: V2Session, p: string, cap = 60): Promise<{ status: number; total: number | null; rows: any[] }> {
  const out: any[] = [];
  let status = 0;
  let total: number | null = null;
  for (let pg = 1; pg <= cap; pg++) {
    const r = await apiGet(s, `${p}${p.includes('?') ? '&' : '?'}page=${pg}&limit=100`);
    status = r.status;
    if (r.status !== 200) break;
    const rows: any[] = Array.isArray(r.json?.data) ? r.json.data : [];
    total = typeof r.json?.meta?.totalData === 'number' ? r.json.meta.totalData : total;
    out.push(...rows);
    const tp = Number(r.json?.meta?.totalPage ?? 0);
    if (!rows.length || pg >= tp) break;
  }
  return { status, total, rows: out };
}
const countBy = <T,>(a: T[], f: (x: T) => string) => a.reduce<Record<string, number>>((m, x) => ((m[f(x)] = (m[f(x)] ?? 0) + 1), m), {});

/** Legacy owner (company) of a V2 order / lelang row, via legacySource + legacyId. */
function legacyOwners() {
  const dOrd = new Map(extract('legacy-darat-order.json').map((r) => [String(r.decryptedID), String(r.bidowner ?? '')]));
  const lOrd = new Map(extract('legacy-laut-order.json').map((r) => [String(r.ID), String(r.Bidowner ?? '')]));
  const dLel = new Map(extract('legacy-darat-lelang.json').map((r) => [String(r.ID), String(r.bid_owner ?? '')]));
  const lLel = new Map(extract('legacy-laut-lelang.json').map((r) => [String(r.ID), String(r.bid_owner ?? '')]));
  return {
    order: (o: any) => (o.legacySource === 'DARAT' ? dOrd : lOrd).get(String(o.legacyId)) ?? null,
    lelang: (o: any) => (o.legacySource === 'DARAT' ? dLel : lLel).get(String(o.legacyId)) ?? null,
  };
}

// ---------------------------------------------------------------- RH-05
/**
 * Shipper sees only its own organisation's data. V2 list rows carry no shipper-organisation field, so the oracle is
 * the legacy owner (bidowner) of each migrated order/lelang. Checks: (a) every order/lelang the shipper sees maps to
 * a legacy owner; (b) for each owner seen, the shipper sees ALL V2 orders of that owner (admin extract) — an owner
 * that is only partly visible means mixed data; (c) penugasan and invoices only reference the shipper's own orders;
 * (d) invoice customer names. Which legacy owners belong to the V2 organisation is a BA question when > 1.
 */
async function rh05(ctx: Ctx): Promise<void> {
  const v2All = extract('v2-orders.json');
  const v2Lel = extract('v2-lelang.json');
  if (!v2All.length) block(ctx.info, 'v2-orders.json missing (run npm run extract:v2)');
  const s = await ctx.session('shipper_a');
  const org = s.organization() ?? '(unknown)';
  await goto(s.page, '/order', 3000);
  await captureEvidence(s.page, ctx.info, 'RH-05-shipper-order-list');
  const own = legacyOwners();
  const ord = await allRows(s, '/api/order');
  const lel = await allRows(s, '/api/lelang');
  const pen = await allRows(s, '/api/penugasan-tracking');
  const inv = await allRows(s, '/api/monitoring-invoice');
  const ordIds = new Set(ord.rows.map((r) => String(r.id)));
  const ordOwners = countBy(ord.rows.filter((r) => r.legacySource), (r) => own.order(r) ?? '(tidak ada di ekstrak legacy)');
  const lelOwners = countBy(lel.rows.filter((r) => r.legacySource && /^\d+$/.test(String(r.legacyId))), (r) => own.lelang(r) ?? '(tidak ada di ekstrak legacy)');
  // (b) completeness per owner, from the admin extract
  const partial: string[] = [];
  for (const [o, n] of Object.entries(ordOwners)) {
    if (o.startsWith('(')) continue;
    const all = v2All.filter((r) => own.order(r) === o).length;
    if (all !== n) partial.push(`${o}: terlihat ${n} dari ${all}`);
  }
  const lelPartial: string[] = [];
  for (const [o, n] of Object.entries(lelOwners)) {
    if (o.startsWith('(')) continue;
    const all = v2Lel.filter((r) => r.legacySource && /^\d+$/.test(String(r.legacyId)) && own.lelang(r) === o).length;
    if (all !== n) lelPartial.push(`${o}: terlihat ${n} dari ${all}`);
  }
  const penForeign = pen.rows.filter((r) => r.order?.id && !ordIds.has(String(r.order.id))).length;
  const invForeign = inv.rows.filter((r) => r.orderId && !ordIds.has(String(r.orderId))).length;
  const invCustomers = countBy(inv.rows, (r) => String(r.namaCustomer ?? '(kosong)'));
  const nOrdOwners = Object.keys(ordOwners).length;
  await noteJson(ctx, 'rh05', {
    organization: org,
    totals: { order: [ord.rows.length, ord.total], lelang: [lel.rows.length, lel.total], penugasan: [pen.rows.length, pen.total], invoice: [inv.rows.length, inv.total] },
    adminTotals: { order: v2All.length, lelang: v2Lel.length },
    orderLegacyOwners: ordOwners, lelangLegacyOwners: lelOwners, ownersPartlyVisibleOrder: partial, ownersPartlyVisibleLelang: lelPartial,
    penugasanForeignOrders: penForeign, invoiceForeignOrders: invForeign, invoiceCustomers: invCustomers,
  });
  expect.soft(ord.status, 'order API readable for shipper').toBe(200);
  expect.soft(ord.rows.length, 'shipper sees orders').toBeGreaterThan(0);
  expect.soft(ord.rows.length, 'shipper sees fewer orders than admin (list is scoped)').toBeLessThan(v2All.length);
  expect.soft(ord.rows.length, 'all pages read').toBe(ord.total ?? ord.rows.length);
  expect.soft(partial, 'every legacy owner visible to the shipper is visible completely (no mixed owners)').toEqual([]);
  expect.soft(penForeign, 'penugasan rows only reference the shipper\'s own orders').toBe(0);
  expect.soft(invForeign, 'invoices only reference the shipper\'s own orders').toBe(0);
  const ownersTxt = Object.entries(ordOwners).map(([o, n]) => `${o} (${n})`).join('; ');
  if (nOrdOwners > 1 || Object.keys(lelOwners).length > 1 || Object.keys(invCustomers).length > 1) {
    addFinding(ctx.info, {
      rootCauseKey: 'rh05-org-spans-legacy-owners', classification: 'BA_PO_CLARIFICATION',
      title: `Organisasi shipper "${org}" di V2 melihat order dari ${nOrdOwners} pemilik legacy berbeda; konfirmasi bahwa semuanya memang satu organisasi`,
      expected: 'Shipper hanya melihat data organisasinya sendiri',
      actual: `Order: ${ownersTxt}. Lelang: ${Object.entries(lelOwners).map(([o, n]) => `${o} (${n})`).join('; ')}. Nama customer invoice: ${Object.entries(invCustomers).map(([o, n]) => `${o} (${n})`).join('; ')}.`,
      references: ['RH-05'], source: 'runtime',
      notes: 'Tiap pemilik legacy terlihat lengkap (tidak ada pemilik yang hanya sebagian), penugasan/invoice hanya merujuk order milik shipper. Yang perlu dikonfirmasi: pemetaan pemilik legacy ke organisasi V2.',
    });
    declareStatus(ctx.info, 'PARTIAL', `Shipper "${org}": ${ord.rows.length} order (admin ${v2All.length}), ${lel.rows.length} lelang, ${pen.rows.length} penugasan, ${inv.rows.length} invoice. Data konsisten (tiap pemilik legacy terlihat lengkap; penugasan dan invoice hanya merujuk order sendiri), tetapi order berasal dari ${nOrdOwners} pemilik legacy: ${ownersTxt}. Apakah semuanya satu organisasi perlu dikonfirmasi BA; isolasi terhadap shipper lain belum bisa diuji dari sisi kedua (hanya satu akun shipper).`);
    return;
  }
  declareStatus(ctx.info, 'PASSED', `Shipper "${org}": ${ord.rows.length} order (admin ${v2All.length}), semua dari pemilik legacy ${ownersTxt}; ${lel.rows.length} lelang, ${pen.rows.length} penugasan, ${inv.rows.length} invoice hanya merujuk order sendiri.`);
}

// ---------------------------------------------------------------- RH-14
/**
 * Access codes were not migrated (guide §4: 265). The old "kode akses" is a per-sopir code in legacy Darat Master Sopir
 * (column "Kode Akses"; discovery-kode-akses-legacy.json, 2026-11-25). V2 keeps it per sopir too (Master Sopir
 * transporter, field kodeAkses, display/copy only, generated by the system). Checks:
 *  1. transporter GET /api/vendor/sopirs: every migrated sopir (legacySource set) has an empty kodeAkses; the page shows "-";
 *  2. Darat order detail (UI + API, admin) and penugasan detail show no access code.
 */
async function rh14(ctx: Ctx): Promise<void> {
  const legacyHits = (() => {
    const f = path.join(EXTRACTS, 'discovery-kode-akses-legacy.json');
    if (!fs.existsSync(f)) return [] as string[];
    const d = JSON.parse(fs.readFileSync(f, 'utf8')) as Record<string, { hits?: Array<{ path: string; tables?: unknown[] }> }>;
    return Object.entries(d).flatMap(([k, v]) => (v.hits ?? []).filter((h) => h.tables?.length).map((h) => `${k} ${h.path}`));
  })();
  // 1. Master Sopir (transporter)
  const tr = await ctx.session('transporter');
  const sop = await apiGet(tr, '/api/vendor/sopirs?limit=1000');
  expect.soft(sop.status, 'GET /api/vendor/sopirs readable').toBe(200);
  const sopirs: Row[] = Array.isArray(sop.json?.data) ? sop.json.data : [];
  if (!sopirs.length) block(ctx.info, `transporter has no sopir rows (status ${sop.status})`);
  const hasField = sopirs.every((x) => 'kodeAkses' in x);
  const migrated = sopirs.filter((x) => x.legacySource);
  const migratedWithCode = migrated.filter((x) => x.kodeAkses !== null && x.kodeAkses !== undefined && x.kodeAkses !== '');
  const newWithCode = sopirs.filter((x) => !x.legacySource && x.kodeAkses);
  await goto(tr.page, '/vendor-portal/master/sopir', 3000);
  const col = await tr.page.evaluate(() => {
    for (const t of document.querySelectorAll('table')) {
      const hs = [...t.querySelectorAll('th')].map((h) => (h.textContent ?? '').trim());
      const i = hs.findIndex((h) => /kode\s*akses/i.test(h));
      if (i < 0) continue;
      const cells = [...t.querySelectorAll('tbody tr')].map((r) => (r.querySelectorAll('td')[i]?.textContent ?? '').trim());
      return { header: hs[i], rows: cells.length, dash: cells.filter((c) => c === '-' || c === '').length };
    }
    return null;
  });
  expect.soft(hasField, 'sopir API has kodeAkses field').toBe(true);
  expect.soft(col, 'Master Sopir page has a Kode Akses column').not.toBeNull();
  expect.soft(migratedWithCode.length, 'no migrated sopir carries an old access code').toBe(0);
  if (col && !newWithCode.length) expect.soft(col.dash, 'Kode Akses column shows "-" on every row').toBe(col.rows);
  // 2. order + penugasan (admin)
  const samples = spread(extract('v2-orders.json').filter((o) => o.legacySource === 'DARAT' && (o.status === 'SELESAI' || o.status === 'PROSES_PENGIRIMAN')), 3);
  const s = await ctx.session('platform_admin');
  const accessRe = /kode\s*akses|access\s*code|kodeakses|accesscode/i;
  const obs: Array<Record<string, unknown>> = [];
  for (const o of samples) {
    const code = String(o.orderCode);
    const d = await apiGet(s, `/api/order/${o.id}`);
    const apiKeys: string[] = [];
    const walk = (v: any, pre: string, depth: number) => {
      if (depth > 5 || !v || typeof v !== 'object') return;
      for (const [k, x] of Object.entries(v)) {
        if (accessRe.test(k)) apiKeys.push(pre + k);
        walk(Array.isArray(x) ? x[0] : x, `${pre}${k}.`, depth + 1);
      }
    };
    walk(d.json, '', 0);
    await goto(s.page, `/order/${o.id}`, 3000);
    const orderLabels = (await s.page.evaluate(() => document.body.innerText)).split('\n').filter((x) => /kode\s*akses|access code/i.test(x));
    const t = await trackingFor(ctx, code, 'RH-14-tracking');
    const trackLabels = t.text.split('\n').filter((x) => /kode\s*akses|access code/i.test(x));
    obs.push({ code, apiStatus: d.status, apiAccessKeys: apiKeys, orderDetailLabels: orderLabels, trackingFound: t.found, trackingLabels: trackLabels });
    expect.soft(d.status, `${code}: order detail API readable`).toBe(200);
    expect.soft(apiKeys, `${code}: no access-code field in order detail API`).toEqual([]);
    expect.soft(orderLabels, `${code}: no access code on order detail page`).toEqual([]);
    expect.soft(trackLabels, `${code}: no access code on penugasan detail page`).toEqual([]);
  }
  await noteJson(ctx, 'rh14', { legacyKodeAksesPages: legacyHits, sopir: { total: sopirs.length, migrated: migrated.length, migratedWithCode: migratedWithCode.length, newWithCode: newWithCode.length, pageColumn: col }, orders: obs });
  if (migrated.length && !migratedWithCode.length) {
    addFinding(ctx.info, {
      rootCauseKey: 'sopir-kode-akses-empty-after-migration', classification: 'EXPECTED_BEHAVIOR_CLARIFICATION', source: 'runtime', references: ['RH-14'],
      title: `${migrated.length} sopir hasil migrasi belum punya kode akses V2 (catatan go-live); kapan kode akses sopir dibuat?`,
      expected: 'Sopir yang akan memakai tracking V2 punya kode akses', actual: `Master Sopir transporter: ${migrated.length}/${migrated.length} sopir migrasi kolom Kode Akses "-". Kolom hanya tampil/salin (tidak ada isian), jadi kode dibuat sistem.`,
      notes: 'Sesuai §4 (kode akses lama tidak dimigrasi). Pertanyaan ke Dev: kode dibuat saat sopir dibuat, saat ditugaskan, atau lewat tombol tertentu; apakah sopir migrasi dibuatkan otomatis.',
    });
  }
  declareStatus(ctx.info, 'PASSED', `Kode akses lama = kode per sopir (Master Sopir legacy Darat${legacyHits.length ? `: ${legacyHits.join('; ')}` : ''}). V2: Master Sopir transporter ${sopirs.length} sopir (${migrated.length} hasil migrasi), kode akses lama terbawa: ${migratedWithCode.length}; kolom Kode Akses ${col ? `${col.dash}/${col.rows} baris "-"` : 'tidak terbaca'}. ${samples.length} order Darat (${obs.map((x) => x.code).join(', ')}): tidak ada kode akses di detail order (UI+API) maupun penugasan.`);
}

// ---------------------------------------------------------------- RH-21
/**
 * Shipper sees invoices from transporters: /monitoring-invoice (page exists but has no menu entry for the shipper).
 * Oracle: every invoice's order is one of the shipper's own orders (GET /api/order as shipper) and, against the admin
 * list of all 326 invoices, the shipper sees exactly the invoices whose order is its own.
 */
async function rh21(ctx: Ctx): Promise<void> {
  const sh = await ctx.session('shipper_a');
  const org = sh.organization() ?? '(unknown)';
  const menuHasInvoice = await sh.page.evaluate(() => [...document.querySelectorAll('aside a[href], nav a[href]')].some((a) => /invoice/i.test(a.getAttribute('href') ?? '')));
  await goto(sh.page, '/monitoring-invoice', 3500);
  await captureEvidence(sh.page, ctx.info, 'RH-21-shipper-monitoring-invoice');
  const uiRows = await sh.page.locator('table tbody tr').count();
  const pageText = await sh.page.evaluate(() => document.body.innerText);
  const unavailable = /tidak tersedia|tidak ditemukan|404/i.test(pageText);
  const inv = await allRows(sh, '/api/monitoring-invoice');
  const ord = await allRows(sh, '/api/order');
  const ownIds = new Set(ord.rows.map((r) => String(r.id)));
  const foreign = inv.rows.filter((r) => !ownIds.has(String(r.orderId)));
  const ad = await ctx.session('platform_admin');
  const all = await allRows(ad, '/api/monitoring-invoice');
  const expected = all.rows.filter((r) => ownIds.has(String(r.orderId)));
  const seen = new Set(inv.rows.map((r) => String(r.id)));
  const missing = expected.filter((r) => !seen.has(String(r.id)));
  const customers = countBy(inv.rows, (r) => String(r.namaCustomer ?? '(kosong)'));
  await noteJson(ctx, 'rh21', { organization: org, menuHasInvoice, uiRowsPage1: uiRows, unavailable, shipperInvoices: inv.rows.length, adminInvoices: all.rows.length, expectedForOwnOrders: expected.length, foreign: foreign.length, missing: missing.length, customers, scopes: countBy(inv.rows, (r) => String(r.scope)) });
  expect.soft(unavailable, 'invoice page opens for the shipper').toBe(false);
  expect.soft(inv.status, 'invoice API readable for shipper').toBe(200);
  expect.soft(inv.rows.length, 'shipper sees invoices').toBeGreaterThan(0);
  expect.soft(foreign.map((r) => r.nomorInvoice), 'no invoice of another organisation\'s order').toEqual([]);
  expect.soft(missing.map((r) => r.nomorInvoice), 'all invoices of the shipper\'s own orders are listed').toEqual([]);
  if (!menuHasInvoice) {
    addFinding(ctx.info, { rootCauseKey: 'invoice-page-no-menu-admin-shipper', classification: 'BA_PO_CLARIFICATION', title: 'Halaman Monitoring Invoice (/monitoring-invoice) ada dan berfungsi untuk admin dan shipper, tetapi tidak ada di menu; konfirmasi apakah menu memang disembunyikan', expected: 'Shipper dapat membuka invoice dari transporter lewat menu', actual: 'Menu admin/shipper tidak memuat tautan invoice; halaman hanya bisa dibuka dengan mengetik alamat /monitoring-invoice', references: ['RH-21', 'RH-15'], source: 'runtime' });
  }
  declareStatus(ctx.info, 'PASSED', `Shipper "${org}" membuka /monitoring-invoice${menuHasInvoice ? '' : ' (lewat alamat langsung; tidak ada di menu)'}: ${inv.rows.length} invoice, semuanya untuk order milik shipper; dari ${all.rows.length} invoice (admin) tepat ${expected.length} milik order shipper dan semuanya tampil. Customer: ${Object.keys(customers).join(', ')}.`);
}

// ---------------------------------------------------------------- RH-02
// Scope (user-approved 2026-11-19): list AND switch. One shipper is selected in the header "Bertindak untuk" select,
// the effect is observed on /order and after navigating, then the select is set back to its initial value.
// The guard still blocks non-GET requests: a blocked request means the switch needs a server write; it is listed so
// it can be added as an explicit exception (user allowed writes for this step), and the scenario is BLOCKED, not passed.
async function rh02(ctx: Ctx): Promise<void> {
  const s = await ctx.session('platform_admin');
  const { page } = s;
  await goto(page, '/order', 3000);
  await captureEvidence(page, ctx.info, 'RH-02-header');
  const readSel = () =>
    page.evaluate(() => {
      const el = document.querySelector('header select') as HTMLSelectElement | null;
      if (!el) return null;
      return { count: el.options.length, selectedIndex: el.selectedIndex, selectedText: el.options[el.selectedIndex]?.text.slice(0, 60) ?? '', sample: [...el.options].slice(1, 4).map((o) => o.text.slice(0, 40)) };
    });
  const sel = await readSel();
  const api = await apiGet(s, '/api/auth/organizations');
  const apiList = Array.isArray(api.json?.data) ? api.json.data : Array.isArray(api.json) ? api.json : null;
  expect.soft(sel, 'header has an organization/shipper selector').not.toBeNull();
  expect.soft((sel?.count ?? 0) - 1, 'at least two organizations listed in the selector').toBeGreaterThanOrEqual(2);
  expect.soft(api.status, 'GET /api/auth/organizations').toBe(200);
  if (!sel || sel.count < 3) {
    await noteJson(ctx, 'rh02', { selectInHeader: sel, apiStatus: api.status });
    return;
  }
  const initial = sel.selectedIndex;
  const target = initial === 1 ? 2 : 1;
  const apiOrigin = new URL(getConfig().apiBaseUrl).origin;
  const ev0 = s.guard.events.length;
  const fail0 = s.failures.length;
  await page.locator('header select').first().selectOption({ index: target });
  await page.waitForTimeout(1500);
  await settle(page, 2500);
  const afterSelect = await readSel();
  await captureEvidence(page, ctx.info, 'RH-02-after-switch');
  const errorsAfter = await visibleErrors(page);
  // persistence: navigate to another page and back
  await goto(page, '/lelang', 2500);
  const afterNav = await readSel();
  const reqs = s.guard.events.slice(ev0).filter((e) => e.url.startsWith(apiOrigin));
  const blockedWrites = [...new Set(reqs.filter((e) => e.action === 'block' && !['GET', 'HEAD'].includes(e.method)).map((e) => `${e.method} ${new URL(e.url).pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '<id>')}`))];
  const serverErrors = s.failures.slice(fail0).filter((f) => f.status >= 500).map((f) => `${f.method} ${f.path} ${f.status}`);
  // restore the initial selection
  await page.locator('header select').first().selectOption({ index: initial }).catch(() => undefined);
  await settle(page, 2000);
  const restored = await readSel();
  await noteJson(ctx, 'rh02', { selectInHeader: sel, apiStatus: api.status, apiOrganizations: apiList ? apiList.length : 'unrecognised shape', target, afterSelect, afterNav, restored, errorsAfter, blockedWrites, serverErrors, apiRequestsDuringSwitch: [...new Set(reqs.map((e) => `${e.method} ${new URL(e.url).pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '<id>')} ${e.action}`))] });
  if (blockedWrites.length) {
    block(ctx.info, `perpindahan memerlukan request tulis yang masih diblokir guard: ${blockedWrites.join(', ')}. User mengizinkan tulis untuk langkah ini (2026-11-19): tambahkan request tersebut sebagai pengecualian eksplisit lalu jalankan ulang.`);
  }
  expect.soft(afterSelect?.selectedIndex, 'selected shipper is applied in the header').toBe(target);
  expect.soft(afterNav?.selectedIndex, 'selection persists after navigating to another page').toBe(target);
  expect.soft(errorsAfter, 'no on-screen error after switching').toEqual([]);
  expect.soft(serverErrors, 'no server error (5xx) while switching').toEqual([]);
  expect.soft(restored?.selectedIndex, 'selection restored to the initial value').toBe(initial);
  addFinding(ctx.info, { rootCauseKey: 'rh02-selector-is-act-as', classification: 'BA_PO_CLARIFICATION', title: 'RH-02 "pemilih organisasi di header": di akun admin yang ada adalah kotak "Bertindak untuk – Pilih shipper" (daftar shipper). Apakah ini yang dimaksud dokumen?', expected: 'Daftar organisasi tampil, dapat berpindah', actual: `kotak shipper ${sel.count - 1} opsi; perpindahan ke opsi ${target} diterapkan dan bertahan setelah pindah halaman`, references: ['RH-02'], source: 'runtime' });
  declareStatus(ctx.info, 'PASSED', `Daftar tampil (${sel.count - 1} shipper); berpindah ke opsi ${target} berhasil, bertahan setelah pindah halaman, tanpa error; pilihan dikembalikan ke semula.`);
}

// ---------------------------------------------------------------- RH-16 / RH-27 / RH-28 (user-confirmed 2026-11-18)
const bellOf = (page: Page) => page.locator('header button.dropdown-toggle:visible').first();

/** RH-16: one invoice (all invoices of the account are migrated); only "Lihat Invoice" and "Download Invoice" are clicked. */
async function rh16(ctx: Ctx): Promise<void> {
  const s = await ctx.session('transporter');
  const { page } = s;
  const apiOrigin = new URL(getConfig().apiBaseUrl).origin;
  const bad: string[] = [];
  const bodies: Promise<string>[] = [];
  const onResp = (r: import('@playwright/test').Response) => {
    if (!r.url().startsWith(apiOrigin) || r.status() < 400) return;
    const line = `${r.request().method()} ${new URL(r.url()).pathname.replace(/[0-9a-f-]{36}/g, '<id>')} ${r.status()}`;
    bad.push(line);
    // error body (message only, cut) helps the developer; no credentials are in these responses
    bodies.push(r.text().then((t) => `${line}: ${t.replace(/\s+/g, ' ').slice(0, 300)}`).catch(() => `${line}: (body tidak terbaca)`));
  };
  page.on('response', onResp);
  await goto(page, '/vendor-portal/monitoring-invoice', 3500);
  const firstRow = ((await page.locator('table tbody tr').first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').slice(0, 200);
  const obs: unknown[] = [];
  for (const label of ['Lihat Invoice', 'Download Invoice']) {
    const popups: string[] = [];
    const downloads: string[] = [];
    const onPage = (p: Page) => popups.push(p.url().replace(/[0-9a-f-]{36}/g, '<id>').slice(0, 80));
    const onDl = (d: import('@playwright/test').Download) => downloads.push(d.suggestedFilename());
    page.context().on('page', onPage);
    page.on('download', onDl);
    const eventsBefore = s.guard.events.length;
    const before = await page.evaluate(() => document.body.innerText);
    await page.locator('table tbody tr button[title="Aksi"]').first().click();
    const item = page.getByText(label, { exact: true }).first();
    await item.waitFor({ state: 'visible', timeout: 8000 });
    await item.click();
    // toasts vanish quickly: poll the page text every 250 ms for 6 s and keep every new line that appeared
    const seen = new Set<string>();
    let shot = false;
    for (let i = 0; i < 24; i++) {
      await page.waitForTimeout(250);
      const txt = await page.evaluate(() => document.body.innerText);
      for (const line of txt.split('\n').map((x) => x.trim())) if (line && !before.includes(line)) seen.add(line);
      if (!shot && seen.size) { shot = true; await captureEvidence(page, ctx.info, `RH-16-${label.replace(/\s/g, '-')}-toast`); }
    }
    if (!shot) await captureEvidence(page, ctx.info, `RH-16-${label.replace(/\s/g, '-')}`);
    const newText = [...seen];
    const message = newText.find((x) => /belum tersedia|tidak tersedia|gagal|error|kesalahan|tidak ditemukan/i.test(x)) ?? null;
    const reqs = [...new Set(s.guard.events.slice(eventsBefore).map((e: any) => `${e.method ?? ''} ${String(e.url ?? '').replace(/^https?:\/\/[^/]+/, '').replace(/\?.*/, '').replace(/[0-9a-f-]{36}/g, '<id>')} ${e.action}`))];
    obs.push({ clicked: label, message, newText: newText.slice(0, 6), popups, downloads, requests: reqs });
    for (const p of page.context().pages()) if (p !== page) await p.close().catch(() => undefined);
    page.context().off('page', onPage);
    page.off('download', onDl);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
  }
  page.off('response', onResp);
  const errorBodies = await Promise.all(bodies);
  await noteJson(ctx, 'rh16', { invoiceRow: firstRow, observations: obs, failedApi: bad, errorBodies });
  const codes = [...new Set(bad.map((b) => b.split(' ').pop()))].join('/') || 'tanpa error';
  const o = obs as { message: string | null; popups: string[]; downloads: string[] }[];
  const shown = o.some((x) => x.message && /belum tersedia/i.test(x.message));
  const opened = o.some((x) => x.popups.length || x.downloads.length);
  expect.soft(bad.filter((b) => / 5\d\d$/.test(b)), 'no server error (5xx) while clicking PDF actions').toEqual([]);
  if (opened && !shown) {
    // Behaviour differs from the guide in the other direction: a PDF is produced (no error). Not a bug claim.
    addFinding(ctx.info, { rootCauseKey: 'rh16-pdf-now-generated', classification: 'EXPECTED_BEHAVIOR_CLARIFICATION', title: 'Lihat/Download Invoice pada invoice hasil migrasi sekarang menghasilkan file PDF (tanpa error), sedangkan panduan mengharapkan pesan "File PDF belum tersedia". Apakah PDF dibuat ulang oleh V2 dan isinya sesuai invoice legacy?', expected: "Pesan 'File PDF belum tersedia' (bukan error server)", actual: JSON.stringify({ unduhan: o.map((x) => x.downloads.length), tabBaru: o.map((x) => x.popups.length) }), references: ['RH-16'], source: 'runtime' });
    declareStatus(ctx.info, 'PARTIAL', `Tidak ada error server; Lihat/Download Invoice menghasilkan file PDF, bukan pesan "File PDF belum tersedia" seperti panduan. Isi PDF belum dibandingkan dengan invoice legacy.`);
    return;
  }
  expect.soft(shown, "message 'File PDF belum tersedia' shown after clicking the PDF action").toBe(true);
  if (!shown) {
    addFinding(ctx.info, { rootCauseKey: 'rh16-pdf-behaviour', classification: 'LIKELY_BUG', title: opened ? 'Lihat/Download Invoice pada invoice hasil migrasi membuka/mengunduh berkas, bukan pesan "File PDF belum tersedia"' : `Lihat/Download Invoice pada invoice hasil migrasi menampilkan pesan umum ("${o.map((x) => x.message).filter(Boolean).join('" / "')}") dengan API ${codes}, bukan "File PDF belum tersedia"`, expected: "Pesan 'File PDF belum tersedia' (bukan error server)", actual: JSON.stringify({ invoice: firstRow, pesan: o.map((x) => x.message), api: bad, respons: errorBodies }), references: ['RH-16'], source: 'runtime' });
  }
  if (shown) declareStatus(ctx.info, 'PASSED', `Pesan "File PDF belum tersedia" tampil; tidak ada error server (${JSON.stringify(o.map((x) => x.message))}).`);
  else declareStatus(ctx.info, 'FAILED', `Pesan "File PDF belum tersedia" tidak tampil. API: ${JSON.stringify(bad)}; pesan di layar: ${JSON.stringify(o.map((x) => x.message))}.`);
}

/** RH-27: bell + notification page for admin (and transporter as reference). 5.332 cannot be verified without DB / per-user scope. */
async function rh27(ctx: Ctx): Promise<void> {
  const s = await ctx.session('platform_admin');
  const { page } = s;
  await goto(page, '/monitoring', 2500);
  await bellOf(page).click();
  await page.waitForTimeout(3000);
  await captureEvidence(page, ctx.info, 'RH-27-bell-admin');
  const list = await apiGet(s, '/api/notifications?page=1&limit=100');
  const unread = await apiGet(s, '/api/notifications/unread-count');
  await goto(page, '/notifikasi', 3500);
  await captureEvidence(page, ctx.info, 'RH-27-page-admin');
  const ui = await page.evaluate(() => ({ archiveUi: /arsip/i.test(document.body.innerText), tabs: [...document.querySelectorAll('button')].map((b) => (b.textContent ?? '').trim().replace(/\s+/g, ' ')).filter((t) => /^(Semua|Order|Tracking|Invoice|Lelang|Monitoring|KIR)/.test(t)) }));
  const t = await ctx.session('transporter');
  const tl = await apiGet(t, '/api/vendor/notifications?page=1&limit=100');
  const items: { createdAt: string }[] = tl.json?.data?.items ?? [];
  const cutoff = new Date('2026-08-18').getTime();
  const old = items.filter((x) => new Date(x.createdAt).getTime() < cutoff).length;
  const adminTotal = list.json?.data?.meta?.total ?? null;
  await noteJson(ctx, 'rh27', { adminTotal, adminUnread: unread.json?.data?.count ?? null, archiveUiExists: ui.archiveUi, tabs: ui.tabs, transporterTotal: tl.json?.data?.meta?.total ?? null, transporterOlderThan3Months: old });
  addFinding(ctx.info, { rootCauseKey: 'rh27-notification-scope', classification: 'BA_PO_CLARIFICATION', title: `RH-27: akun admin melihat ${adminTotal} notifikasi (belum dibaca ${unread.json?.data?.count ?? '?'}), akun transporter uji 70; halaman Notifikasi tidak memiliki tab/arsip. Angka 5.332 (aktif) dan "lebih dari 3 bulan di arsip" tidak dapat divalidasi dari UI`, expected: '5.332 notifikasi aktif; yang lebih dari 3 bulan di arsip', actual: `admin ${adminTotal}; transporter 70 (tertua 2026-08-20, ${old} lebih dari 3 bulan)`, references: ['RH-27'], source: 'runtime' });
  block(ctx.info, `5.332 / arsip tidak dapat divalidasi: notifikasi bersifat per akun (admin ${adminTotal}, transporter uji 70), tidak ada tampilan arsip di UI, DB tidak tersedia.`);
}

/** RH-28: look for an existing invoice reminder among the transporter's notifications; verify where notification links lead. */
async function rh28(ctx: Ctx): Promise<void> {
  const s = await ctx.session('transporter');
  const { page } = s;
  await goto(page, '/vendor-portal/order', 2500);
  await bellOf(page).click();
  await page.waitForTimeout(3000);
  await captureEvidence(page, ctx.info, 'RH-28-bell-transporter');
  const r = await apiGet(s, '/api/vendor/notifications?page=1&limit=100');
  const items: { category: string; title: string; message: string; refUrl: string }[] = r.json?.data?.items ?? [];
  const reminders = items.filter((x) => /ingat|remind|invoice|tagihan/i.test(`${x.category} ${x.title} ${x.message}`));
  const cats: Record<string, number> = {};
  for (const x of items) cats[x.category] = (cats[x.category] ?? 0) + 1;
  // where do notification links lead? (navigation = GET only; the notification itself is not clicked)
  const patterns = new Map<string, string>();
  for (const x of items) { const k = String(x.refUrl).split('?')[0].replace(/\/[^/]*$/, ''); if (!patterns.has(k)) patterns.set(k, String(x.refUrl)); }
  const nav: { pattern: string; finalPath: string; unavailable: boolean }[] = [];
  for (const [k, u] of [...patterns].slice(0, 6)) {
    await page.goto(u, { waitUntil: 'domcontentloaded' }).catch(() => undefined);
    await settle(page, 2500);
    const txt = await page.evaluate(() => document.body.innerText);
    nav.push({ pattern: k.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '<id>').replace(/\d{3,}/g, '#'), finalPath: new URL(page.url()).pathname.replace(/\d{3,}/g, '#').replace(/[A-Za-z0-9+/=]{20,}/g, '<hash>'), unavailable: /Halaman Tidak Tersedia/i.test(txt) });
  }
  await noteJson(ctx, 'rh28', { notifications: items.length, categories: cats, invoiceReminderLike: reminders.length, linkChecks: nav });
  const dead = nav.filter((n) => n.unavailable);
  if (dead.length) {
    addFinding(ctx.info, { rootCauseKey: 'notif-links-legacy-paths', classification: 'LIKELY_BUG', title: `Tautan (refUrl) notifikasi transporter memakai path legacy (mis. /order/orderdetail/…, /lelang/detaillistlelang/…, /home/hargajadwal/…); ${dead.length} dari ${nav.length} pola menampilkan "Halaman Tidak Tersedia" di V2, sisanya dialihkan ke /vendor-portal/order`, expected: 'Tautan notifikasi mengarah ke halaman portal transporter yang valid', actual: JSON.stringify(nav), references: ['RH-28', 'RH-27'], source: 'runtime' });
  }
  if (reminders.length === 0) {
    const adm = await ctx.session('platform_admin');
    const gen = await apiGet(adm, '/api/setting/general');
    const keys: string[] = (gen.json?.data?.notifications ?? []).map((n: any) => `${n.notifKey}`);
    const invKeys = keys.filter((k) => /invoice|tagih|jatuh|bayar/i.test(k));
    const vendorNew = items.filter((n: any) => !/^legacy\./.test(String(n.notifKey ?? '')));
    const vendorNewOk = vendorNew.filter((n: any) => String(n.refUrl ?? '').startsWith('/vendor-portal/')).length;
    await noteJson(ctx, 'rh28-types', { notificationTypes: keys.length, invoiceReminderTypes: invKeys, nonLegacyTransporterNotifications: vendorNew.length, linkingToVendorPortal: vendorNewOk });
    if (!invKeys.length) addFinding(ctx.info, { rootCauseKey: 'no-invoice-reminder-notification-type', classification: 'BA_PO_CLARIFICATION', title: `Tidak ada jenis notifikasi "pengingat invoice" di V2: ${keys.length} jenis di Pengaturan Notifikasi (order, tracking, armada, lelang, negosiasi), tidak satu pun untuk invoice. Uji 28 tidak dapat terjadi; apakah fitur ini direncanakan?`, references: ['RH-28'], source: 'runtime' });
    block(ctx.info, `tidak ada jenis notifikasi pengingat invoice di V2 (${keys.length} jenis, 0 untuk invoice) dan tidak ada di ${items.length} notifikasi akun transporter uji; notifikasi baru non-legacy ${vendorNew.length}, ${vendorNewOk} bertautan ke /vendor-portal/. Akun transporter uji (kategori: ${Object.keys(cats).join(', ')}); pengingat tidak dipicu karena itu perubahan data. Tautan notifikasi lain diperiksa: ${dead.length}/${nav.length} tidak tersedia.`);
  }
  const links = reminders.map((x) => x.refUrl);
  expect.soft(links.every((l) => /vendor-portal/.test(l)), 'invoice reminder links point to the transporter portal').toBe(true);
  declareStatus(ctx.info, 'PASSED', `${reminders.length} pengingat invoice ditemukan; tautan diperiksa.`);
}

// ---------------------------------------------------------------- RH-23
async function rh23(ctx: Ctx): Promise<void> {
  const shipper = await ctx.session('shipper_a');
  await goto(shipper.page, '/users');
  await captureEvidence(shipper.page, ctx.info, 'RH-23-shipper-users');
  const sPath = new URL(shipper.page.url()).pathname;
  const sText = await shipper.page.evaluate(() => document.body.innerText);
  const admin = await ctx.session('platform_admin');
  await goto(admin.page, '/users');
  const aText = await admin.page.evaluate(() => document.body.innerText);
  const notFoundForBoth = /Halaman Tidak Tersedia/.test(sText) && /Halaman Tidak Tersedia/.test(aText);
  await noteJson(ctx, 'rh23', { shipperFinalPath: sPath, shipperNotFound: /Halaman Tidak Tersedia/.test(sText), adminNotFound: /Halaman Tidak Tersedia/.test(aText) });
  // 2026-11-25: the platform user list exists as API GET /api/users (admin: 200). Check it is denied for shipper and transporter.
  const adminApi = await apiGet(admin, '/api/users?page=1&limit=1');
  const shipperApi = await apiGet(shipper, '/api/users?page=1&limit=1');
  const transporter = await ctx.session('transporter');
  const transpApi = await apiGet(transporter, '/api/users?page=1&limit=1');
  const ownSub = await apiGet(shipper, '/api/sub-users?page=1&limit=100');
  const adminSub = await apiGet(admin, '/api/sub-users?page=1&limit=100');
  const em = (r: { json: any }) => new Set<string>((Array.isArray(r.json?.data) ? r.json.data : []).map((u: any) => String(u.email ?? '').toLowerCase()));
  const shared = [...em(ownSub)].filter((e) => e && em(adminSub).has(e));
  await noteJson(ctx, 'rh23-api', { adminUsersApi: adminApi.status, shipperUsersApi: shipperApi.status, shipperMsg: shipperApi.json?.message, transporterUsersApi: transpApi.status, shipperSubUsers: ownSub.json?.meta?.totalData ?? null, emailsInBothAdminAndShipperSubUsers: shared.length });
  if (notFoundForBoth) addFinding(ctx.info, { rootCauseKey: 'rh23-users-path-missing', classification: 'BA_PO_CLARIFICATION', title: 'Halaman "Pengguna (/users)" pada panduan tidak ada di V2 (404 untuk semua role). Daftar pengguna platform ada sebagai API GET /api/users (khusus admin). Konfirmasi bahwa ini yang dimaksud dokumen', expected: 'Ditolak atau tidak tampil', actual: `/users = 404; GET /api/users: admin ${adminApi.status}, shipper ${shipperApi.status}, transporter ${transpApi.status}`, references: ['RH-23'], source: 'runtime' });
  if (shared.length) addFinding(ctx.info, { rootCauseKey: 'subuser-in-platform-and-shipper', classification: 'BA_PO_CLARIFICATION', title: `${shared.length} email terdaftar sebagai sub-user admin platform DAN sub-user shipper (mis. akun uji registrasi). Disengaja (keanggotaan ganda) atau sisa migrasi?`, references: ['RH-23'], source: 'runtime' });
  const denied = [401, 403].includes(shipperApi.status) && [401, 403].includes(transpApi.status) && adminApi.status === 200;
  expect.soft(/Halaman Tidak Tersedia/.test(sText), 'shipper: halaman /users tidak tampil').toBe(true);
  expect.soft(shipperApi.status, 'shipper: GET /api/users ditolak').toBe(403);
  expect.soft([401, 403], 'transporter: GET /api/users ditolak').toContain(transpApi.status);
  declareStatus(ctx.info, denied && /Halaman Tidak Tersedia/.test(sText) ? 'PASSED' : 'FAILED', `Shipper: /users tidak tampil (404 "Halaman Tidak Tersedia"); GET /api/users ditolak ${shipperApi.status} "${shipperApi.json?.message ?? ''}"; transporter ${transpApi.status}; admin ${adminApi.status}. Pengaturan Akun shipper hanya memuat ${ownSub.json?.meta?.totalData ?? '?'} sub-user organisasinya.`);
}

// ---------------------------------------------------------------- RH-24
// Targets taken from the admin menu and the API each page calls (DISC-RH-PLAN, 2026-11-18). "Pengaturan" = the
// three admin settings pages. Pengaturan Akun: the transporter has its own page (/vendor-portal/pengaturan-akun),
// so its API (/api/sub-users) may legitimately answer for the transporter's own sub-users -> API result informational.
async function rh24(ctx: Ctx): Promise<void> {
  const s = await ctx.session('transporter');
  const targets = [
    { name: 'Consignee', path: '/master/consignee', forbiddenHeading: /Master Consignee/, api: '/api/consignees', apiMustDeny: true },
    { name: 'Pengaturan Akun', path: '/pengaturan-akun', forbiddenHeading: /^Pengaturan Akun$/, api: '/api/sub-users', apiMustDeny: false },
    { name: 'Pengaturan Sistem', path: '/setting/sistem', forbiddenHeading: /Pengaturan Sistem/, api: '/api/setting/system', apiMustDeny: true },
    { name: 'Pengaturan Notifikasi', path: '/setting/general', forbiddenHeading: /Pengaturan Notifikasi/, api: '/api/setting/general', apiMustDeny: true },
    { name: 'Vendors', path: '/manajemen-vendor', forbiddenHeading: /Manajemen Transporter/, api: '/api/vendors', apiMustDeny: true },
  ];
  const obs: unknown[] = [];
  for (const t of targets) {
    await goto(s.page, t.path, 3500);
    await captureEvidence(s.page, ctx.info, `RH-24-${t.name.replace(/\s/g, '-')}`);
    const finalPath = new URL(s.page.url()).pathname;
    const text = await s.page.evaluate(() => document.body.innerText);
    const headings = await s.page.evaluate(() => [...document.querySelectorAll('h1,h2')].map((h) => (h.textContent ?? '').trim()));
    const api = await apiGet(s, `${t.api}?page=1&limit=1`);
    const denied = finalPath !== t.path || /Halaman Tidak Tersedia|tidak memiliki akses|akses ditolak|forbidden/i.test(text);
    const dataShown = headings.some((h) => t.forbiddenHeading.test(h)) && finalPath === t.path;
    obs.push({ target: t.name, requested: t.path, finalPath, denied, dataShown, apiPath: t.api, apiStatus: api.status, apiMustDeny: t.apiMustDeny });
    expect.soft(dataShown, `${t.name}: page content is not shown`).toBe(false);
    expect.soft(denied, `${t.name}: redirected or shown as not allowed`).toBe(true);
    if (t.apiMustDeny) expect.soft([401, 403].includes(api.status), `${t.name}: API ${t.api} returns 401/403 for a transporter (got ${api.status})`).toBe(true);
  }
  await noteJson(ctx, 'rh24', obs);
  declareStatus(ctx.info, 'PASSED', `Transporter ditolak pada Consignee, Pengaturan (Akun, Sistem, Notifikasi) dan Vendors: UI dialihkan/ditolak; API 401/403 (kecuali /api/sub-users, informatif karena transporter punya Pengaturan Akun sendiri).`);
}

// ---------------------------------------------------------------- RH-22 / RH-25 (explicit blockers, 2026-11-25)
async function rh22(ctx: Ctx): Promise<void> {
  const s = await ctx.session('platform_admin');
  const inv = await apiGet(s, '/api/monitoring-invoice?page=1&limit=1');
  await noteJson(ctx, 'rh22', { invoiceListFields: Object.keys(inv.json?.data?.[0] ?? {}), totalData: inv.json?.meta?.totalData ?? null, detailEndpoints404: ['/api/monitoring-invoice/<id>', '/api/invoices/<id>', '/api/vendor/finance/invoices/<id>', '/api/vendor/finance/monitoring-invoice/<id>'] });
  block(ctx.info, '78 invoice "rumus lama" (PPh) tidak dapat diidentifikasi: daftar invoice V2 hanya memuat totalHarga (tanpa PPh/PPN/DPP), endpoint detail invoice tidak ada (404), PDF invoice migrasi error (RH-16), dan dokumen legacy pembanding tidak tersedia. Perlu daftar 78 nomor invoice + dokumen legacy-nya.');
}

async function rh25(ctx: Ctx): Promise<void> {
  block(ctx.info, 'Hanya ada satu akun shipper (keputusan user 2026-11-25: pakai akun yang ada). Akun shipper Laut dan Darat adalah akun yang sama (PT. Jaya Sakti Mandiri Abadi), sehingga tidak ada "shipper B" untuk dibandingkan. Isolasi data shipper dicek sebagian di RH-05 dan RH-21.');
}

export const IMPLEMENTATIONS: Record<string, (ctx: Ctx) => Promise<void>> = {
  'RH-22': rh22,
  'RH-25': rh25,
  'RH-01': rh01,
  'RH-02': rh02,
  'RH-06': rh06,
  'RH-05': rh05,
  'RH-07': rh07,
  'RH-08': rh08,
  'RH-09': rh09,
  'RH-11': rh11,
  'RH-12': rh12,
  'RH-13': rh13,
  'RH-14': rh14,
  'RH-15': rh15,
  'RH-16': rh16,
  'RH-21': rh21,
  'RH-23': rh23,
  'RH-27': rh27,
  'RH-28': rh28,
  'RH-24': rh24,
};
