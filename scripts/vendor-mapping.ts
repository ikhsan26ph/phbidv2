/**
 * npm run vendor:mapping — legacy -> V2 vendor (transporter) name mapping, from local extracts only (no network).
 * Joins legacy order lists with data/extracts/v2-orders.json on (legacySource, legacyId) and lists every legacy name
 * whose V2 order shows a different organisation name. The mapping is an observation, NOT a confirmed rule: column
 * "Konfirmasi BA" in the workbook is for the BA. Then re-runs the stored detail comparison with the mapping
 * (SAMA_PEMETAAN) and rebuilds perbandingan-detail-order.xlsx.
 * Output (git-ignored): data/extracts/vendor-mapping.json, pemetaan-vendor.xlsx.
 */
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { norm } from '../src/reconciliation/detail-compare';
import { DETAIL_DIR, VENDOR_MAPPING_FILE, recompare, summarise, writeDetailWorkbook, type DetailRow, type VendorMappingFile } from '../src/reconciliation/detail-compare-report';

type Row = Record<string, any>;
const rd = (n: string): Row[] => JSON.parse(fs.readFileSync(path.join(DETAIL_DIR, n), 'utf8'));
const t = (v: unknown) => String(v ?? '').trim();

async function main() {
  const v2 = rd('v2-orders.json');
  const daratNames = new Set(rd('legacy-darat-order.json').map((r) => norm(t(r.bidder))));
  const cfg = {
    laut: { rows: rd('legacy-laut-order.json'), id: (r: Row) => t(r.ID), name: (r: Row) => t(r.Bidder), no: (r: Row) => t(r.ID_Order), src: 'LAUT' },
    darat: { rows: rd('legacy-darat-order.json'), id: (r: Row) => t(r.decryptedID), name: (r: Row) => t(r.bidder), no: (r: Row) => t(r.nomor_order), src: 'DARAT' },
  };
  const out: VendorMappingFile = { generatedAt: new Date().toISOString(), source: 'legacy-*-order.json vs v2-orders.json (vendorName)', confirmation: 'MENUNGGU_KONFIRMASI_BA', systems: {} };
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Pemetaan vendor');
  ws.addRow(['Sistem', 'Nama vendor di legacy', 'Nama vendor di V2', 'Jumlah order', 'Hanya beda huruf besar/kecil', 'Nama V2 ada sebagai vendor di legacy Darat', 'Konsisten (1 nama lama -> 1 nama V2)', 'Contoh order (V2 / legacy)', 'Konfirmasi BA (Ya/Tidak)', 'Catatan BA']).font = { bold: true };
  const odd = wb.addWorksheet('Order tidak sesuai pola');
  odd.addRow(['Sistem', 'ID order V2', 'No. order legacy', 'Vendor legacy', 'Vendor V2']).font = { bold: true };
  for (const [sys, c] of Object.entries(cfg)) {
    const byId = new Map(v2.filter((o) => o.legacySource === c.src).map((o) => [t(o.legacyId), o]));
    const groups = new Map<string, { name: string; v2: Map<string, Row[]> }>();
    for (const r of c.rows) {
      const o = byId.get(c.id(r));
      const a = c.name(r);
      if (!o || !a) continue;
      const g = groups.get(norm(a)) ?? { name: a, v2: new Map() };
      const b = t(o.vendorName);
      g.v2.set(b, [...(g.v2.get(b) ?? []), { code: o.orderCode, no: c.no(r) }]);
      groups.set(norm(a), g);
    }
    const pairs: VendorMappingFile['systems'][string]['pairs'] = [];
    const mapping: Record<string, string> = {};
    for (const g of groups.values()) {
      const variants = [...g.v2.entries()].sort((x, y) => y[1].length - x[1].length);
      const renamed = variants.filter(([b]) => b !== g.name);
      if (!renamed.length) continue;
      const [top, orders] = variants[0];
      const consistent = variants.length === 1;
      if (top !== g.name) mapping[g.name] = top;
      const total = variants.reduce((s, [, x]) => s + x.length, 0);
      const p = { legacy: g.name, v2: top, orders: total, caseOnly: norm(top) === norm(g.name), v2NameInDaratLegacy: daratNames.has(norm(top)), consistent, v2Variants: Object.fromEntries(variants.map(([b, x]) => [b, x.length])) };
      pairs.push(p);
      ws.addRow([sys, p.legacy, p.v2, p.orders, p.caseOnly ? 'Ya' : 'Tidak', p.v2NameInDaratLegacy ? 'Ya' : 'Tidak', consistent ? 'Ya' : `Tidak: ${variants.map(([b, x]) => `${b} (${x.length})`).join('; ')}`, orders.slice(0, 3).map((x) => `${x.code} / ${x.no}`).join('; '), '', '']);
      for (const [b, xs] of variants.slice(1)) for (const x of xs) odd.addRow([sys, x.code, x.no, g.name, b]);
    }
    pairs.sort((x, y) => y.orders - x.orders);
    out.systems[sys] = { mapping, pairs };
    console.log(`${sys}: ${groups.size} nama vendor legacy, ${pairs.length} tampil dengan nama lain di V2 (${pairs.filter((p) => p.caseOnly).length} hanya beda huruf), ${pairs.reduce((s, p) => s + p.orders, 0)} order; tidak konsisten: ${pairs.filter((p) => !p.consistent).length}`);
  }
  ws.columns.forEach((col) => (col.width = 30));
  odd.columns.forEach((col) => (col.width = 30));
  fs.writeFileSync(VENDOR_MAPPING_FILE, JSON.stringify(out, null, 2));
  await wb.xlsx.writeFile(path.join(DETAIL_DIR, 'pemetaan-vendor.xlsx'));

  // re-evaluate the stored detail comparison with the mapping
  for (const sys of ['laut', 'darat'] as const) {
    const f = path.join(DETAIL_DIR, `detail-compare-${sys}.json`);
    if (!fs.existsSync(f)) continue;
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    j.rows = recompare(sys, j.rows as DetailRow[], out.systems[sys]?.mapping);
    Object.assign(j, summarise(j.rows), { vendorMappingApplied: out.generatedAt });
    fs.writeFileSync(f, JSON.stringify(j, null, 2));
    console.log(`${sys} detail compare, Vendor / transporter:`, JSON.stringify(j.perField['Vendor / transporter']));
  }
  await writeDetailWorkbook();
}
main().catch((e) => { console.error(e); process.exit(1); });
