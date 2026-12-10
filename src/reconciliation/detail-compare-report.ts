import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { COMPARE_RESULTS, compareFields, type Comparison, type CompareResult, type Fields, type OrgMapping } from './detail-compare';

/**
 * Shared summary/workbook code for the order detail comparison (tests/migration/detail-compare.spec.ts and
 * scripts/vendor-mapping.ts). Local files only (git-ignored, business data).
 */
export const DETAIL_DIR = path.resolve(__dirname, '..', '..', 'data', 'extracts');
export const VENDOR_MAPPING_FILE = path.join(DETAIL_DIR, 'vendor-mapping.json');

export interface DetailRow { status: string; legacyNo: string; orderCode: string; v2Status: string; legacyStatusOnPage: string; comparisons: Comparison[]; legacy: Fields; v2: Fields; error?: string }
export interface VendorMappingFile {
  generatedAt: string; source: string; confirmation: string;
  systems: Record<string, { mapping: OrgMapping; pairs: Array<{ legacy: string; v2: string; orders: number; caseOnly: boolean; v2NameInDaratLegacy: boolean; consistent: boolean; v2Variants: Record<string, number> }> }>;
}

export function loadOrgMapping(sys: string): OrgMapping | undefined {
  if (!fs.existsSync(VENDOR_MAPPING_FILE)) return undefined;
  return (JSON.parse(fs.readFileSync(VENDOR_MAPPING_FILE, 'utf8')) as VendorMappingFile).systems[sys]?.mapping;
}

export function summarise(rows: DetailRow[]) {
  const perField: Record<string, Partial<Record<CompareResult, number>>> = {};
  const perStatusField: Record<string, Record<string, Partial<Record<CompareResult, number>>>> = {};
  for (const r of rows) for (const cmp of r.comparisons) {
    const pf = (perField[cmp.field] ??= {});
    pf[cmp.result] = (pf[cmp.result] ?? 0) + 1;
    const ps = ((perStatusField[r.status] ??= {})[cmp.field] ??= {});
    ps[cmp.result] = (ps[cmp.result] ?? 0) + 1;
  }
  return { perField, perStatusField };
}

/** Re-runs compareFields on stored page fields (no browser), e.g. after the vendor mapping changed. */
export function recompare(sys: 'laut' | 'darat', rows: DetailRow[], orgMap?: OrgMapping): DetailRow[] {
  return rows.map((r) => (r.error ? r : { ...r, comparisons: compareFields(r.legacy, r.v2, sys, orgMap) }));
}

export async function writeDetailWorkbook(dir = DETAIL_DIR) {
  const wb = new ExcelJS.Workbook();
  const R = COMPARE_RESULTS;
  const sum = wb.addWorksheet('Ringkasan per kolom');
  sum.addRow(['Sistem', 'Kolom', ...R]).font = { bold: true };
  const st = wb.addWorksheet('Per status');
  st.addRow(['Sistem', 'Status legacy', 'Kolom', ...R]).font = { bold: true };
  const det = wb.addWorksheet('Detail per order');
  det.addRow(['Sistem', 'Status legacy', 'No. order legacy', 'ID order V2', 'Status V2', 'Kolom', 'Hasil', 'Legacy', 'V2']).font = { bold: true };
  const raw = wb.addWorksheet('Kolom mentah');
  raw.addRow(['Sistem', 'ID order V2', 'Sisi', 'Kolom', 'Nilai']).font = { bold: true };
  for (const sys of ['laut', 'darat']) {
    const f = path.join(dir, `detail-compare-${sys}.json`);
    if (!fs.existsSync(f)) continue;
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    for (const [field, v] of Object.entries(j.perField as Record<string, Record<string, number>>)) sum.addRow([sys, field, ...R.map((x) => v[x] ?? 0)]);
    for (const [s, fields] of Object.entries(j.perStatusField as Record<string, Record<string, Record<string, number>>>)) for (const [field, v] of Object.entries(fields)) st.addRow([sys, s, field, ...R.map((x) => v[x] ?? 0)]);
    for (const r of j.rows as DetailRow[]) {
      if (r.error) det.addRow([sys, r.status, r.legacyNo, r.orderCode, r.v2Status, '(gagal dibuka)', 'ERROR', r.error, '']);
      for (const c of r.comparisons) det.addRow([sys, r.status, r.legacyNo, r.orderCode, r.v2Status, c.field, c.result, c.legacy, c.v2]);
      for (const [side, fields] of [['legacy', r.legacy], ['V2', r.v2]] as const) for (const [k, vs] of Object.entries(fields).filter(([k]) => !k.startsWith('_'))) raw.addRow([sys, r.orderCode, side, k, vs.join(' | ').slice(0, 500)]);
    }
  }
  for (const ws of [sum, st, det, raw]) ws.columns.forEach((col) => (col.width = 24));
  await wb.xlsx.writeFile(path.join(dir, 'perbandingan-detail-order.xlsx'));
}
