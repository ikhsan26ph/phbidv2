/**
 * Compare two V2 snapshots record by record: BASE = "versi panduan" (LAN server extract of 2026-11-19; its Order/Lelang/
 * Invoice counts equal the guide §2 figures) and TARGET = current extract (staging since 2026-11-23).
 * Local files only; no network. V2 ids are stable across both migrations, so records are matched by `id`.
 * Lists, per entity: records only in TARGET, only in BASE, and records whose fields differ (with "terisi → kosong" /
 * "kosong → terisi" marked). Output (git-ignored, contains business data):
 *   data/extracts/snapshot-diff.json, data/extracts/perbedaan-versi-data.xlsx
 *   npm run compare:snapshots [-- <baseDir> <targetDir>]
 */
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';

type Row = Record<string, unknown>;
const ROOT = path.resolve(__dirname, '..', 'data', 'extracts');
const BASE = path.resolve(process.argv[2] ?? path.join(ROOT, 'lan-2026-11-19'));
const TARGET = path.resolve(process.argv[3] ?? ROOT);
/** legacy export date used by the guide (user clarification 2026-11-17) */
const EXPORT_CUTOFF = '2026-11-02T23:59:59+07:00';
/** fields that change with the clock or with the migration run itself, not with the data */
const VOLATILE = new Set(['sisaHari', 'sisaHariLabel', 'sisaHariKedaluwarsa', 'terakhirDisimpanAt', 'kedaluwarsaAt', 'draftAlertDays']);

interface Entity { name: string; file: string; label: (r: Row) => string; created?: (r: Row) => string | undefined }
const ENTITIES: Entity[] = [
  { name: 'Order', file: 'v2-orders.json', label: (r) => `${r.orderCode} (${r.legacySource} legacy ${r.legacyId})`, created: (r) => r.createdAt as string },
  { name: 'Lelang', file: 'v2-lelang.json', label: (r) => `${r.noLelang ?? '-'} / lama ${r.legacyNo ?? '-'} (${r.legacySource} legacy ${r.legacyId})`, created: (r) => r.createdAt as string },
  { name: 'Invoice', file: 'v2-invoices.json', label: (r) => `${r.nomorInvoice} (order ${r.orderCode})`, created: (r) => r.tanggalInvoice as string },
  { name: 'Penugasan (baris tracking)', file: 'v2-penugasan.json', label: (r) => `order ${r.orderCode}, penugasan ${String(r.penugasanId).slice(0, 8)}` },
];

const rd = (dir: string, f: string): Row[] | null => (fs.existsSync(path.join(dir, f)) ? (JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as Row[]) : null);
const empty = (v: unknown) => v === null || v === undefined || v === '' || v === '-';
const show = (v: unknown) => (empty(v) ? '(kosong)' : typeof v === 'object' ? JSON.stringify(v) : String(v));
const filledFields = (r: Row) => Object.keys(r).filter((k) => !VOLATILE.has(k) && !empty(r[k]));
const emptyFields = (r: Row) => Object.keys(r).filter((k) => !VOLATILE.has(k) && empty(r[k]));
const afterCutoff = (d?: string) => !!d && new Date(d).getTime() > new Date(EXPORT_CUTOFF).getTime();

const out: Record<string, unknown> = { generatedAt: new Date().toISOString(), base: BASE, target: TARGET, exportCutoff: EXPORT_CUTOFF, entities: {} as Record<string, unknown> };
const detailRows: Record<string, unknown[][]> = {};
const summaryRows: unknown[][] = [];

for (const e of ENTITIES) {
  const a = rd(BASE, e.file);
  const b = rd(TARGET, e.file);
  if (!a || !b) {
    (out.entities as Record<string, unknown>)[e.name] = { skipped: `missing ${!a ? 'base' : 'target'} file ${e.file}` };
    continue;
  }
  const ma = new Map(a.map((r) => [String(r.id), r]));
  const mb = new Map(b.map((r) => [String(r.id), r]));
  const onlyTarget = b.filter((r) => !ma.has(String(r.id)));
  const onlyBase = a.filter((r) => !mb.has(String(r.id)));
  const changed: Array<{ id: string; label: string; fields: Array<{ field: string; base: string; target: string; kind: string }> }> = [];
  for (const r of b) {
    const o = ma.get(String(r.id));
    if (!o) continue;
    const fields: Array<{ field: string; base: string; target: string; kind: string }> = [];
    for (const k of new Set([...Object.keys(o), ...Object.keys(r)])) {
      if (VOLATILE.has(k)) continue;
      if (JSON.stringify(o[k] ?? null) === JSON.stringify(r[k] ?? null)) continue;
      const kind = empty(o[k]) && !empty(r[k]) ? 'kosong → terisi' : !empty(o[k]) && empty(r[k]) ? 'terisi → kosong' : 'nilai berubah';
      fields.push({ field: k, base: show(o[k]), target: show(r[k]), kind });
    }
    if (fields.length) changed.push({ id: String(r.id), label: e.label(r), fields });
  }
  const describe = (r: Row) => ({ id: String(r.id), label: e.label(r), created: e.created?.(r) ?? null, afterExport: afterCutoff(e.created?.(r)), filled: filledFields(r), empty: emptyFields(r), status: r.status ?? null });
  const added = onlyTarget.map(describe);
  const removed = onlyBase.map(describe);
  const fieldCount: Record<string, number> = {};
  for (const c of changed) for (const f of c.fields) fieldCount[`${f.field} (${f.kind})`] = (fieldCount[`${f.field} (${f.kind})`] ?? 0) + 1;
  const explainedByDate = e.created ? added.every((x) => x.afterExport) && removed.length === 0 : null;
  const entity = {
    base: a.length, target: b.length, difference: b.length - a.length,
    onlyInTarget: added, onlyInBase: removed, changed, changedFieldCounts: fieldCount,
    explainedByNewerSnapshot: explainedByDate,
    explanation: e.created
      ? `${added.length} hanya di staging (${added.filter((x) => x.afterExport).length} dibuat setelah export ${EXPORT_CUTOFF.slice(0, 10)}), ${removed.length} hanya di versi panduan, ${changed.length} isi berbeda`
      : `${added.length} hanya di staging, ${removed.length} hanya di versi panduan, ${changed.length} isi berbeda (tanggal dibuat tidak tersedia)`,
  };
  if (e.file === 'v2-penugasan.json') {
    const pa = new Set(a.map((r) => String(r.penugasanId)));
    const pb = new Set(b.map((r) => String(r.penugasanId)));
    Object.assign(entity, { distinctPenugasan: { base: pa.size, target: pb.size, onlyInTarget: [...pb].filter((x) => !pa.has(x)).length, onlyInBase: [...pa].filter((x) => !pb.has(x)).length } });
  }
  (out.entities as Record<string, unknown>)[e.name] = entity;
  summaryRows.push([e.name, a.length, b.length, b.length - a.length, added.length, removed.length, changed.length, explainedByDate === null ? 'tidak bisa dinilai (tanpa tanggal)' : explainedByDate ? 'ya' : 'tidak', Object.entries(fieldCount).map(([k, n]) => `${k}: ${n}`).join('; ')]);
  const rows: unknown[][] = [];
  for (const x of added) rows.push(['Hanya di staging', x.label, x.created ?? '', x.afterExport ? 'dibuat setelah export' : 'dibuat sebelum/saat export', '', '', '', `terisi: ${x.filled.join(', ')}`, `kosong: ${x.empty.join(', ') || '-'}`]);
  for (const x of removed) rows.push(['Hanya di versi panduan', x.label, x.created ?? '', '', '', '', '', `terisi: ${x.filled.join(', ')}`, `kosong: ${x.empty.join(', ') || '-'}`]);
  for (const c of changed) for (const f of c.fields) rows.push(['Isi berbeda', c.label, '', '', f.field, f.base, f.target, f.kind, '']);
  detailRows[e.name] = rows;
}

fs.writeFileSync(path.join(ROOT, 'snapshot-diff.json'), JSON.stringify(out, null, 2));

(async () => {
  const wb = new ExcelJS.Workbook();
  const sum = wb.addWorksheet('Ringkasan');
  sum.addRow([`Versi panduan (base): ${BASE}`]);
  sum.addRow([`Staging (target): ${TARGET}`]);
  sum.addRow([`Batas export legacy panduan: ${EXPORT_CUTOFF}`]);
  sum.addRow([]);
  const h = sum.addRow(['Data', 'Versi panduan', 'Staging', 'Selisih', 'Hanya di staging', 'Hanya di versi panduan', 'Isi berbeda', 'Selisih jumlah seluruhnya data baru setelah export?', 'Kolom yang berbeda (jumlah record)']);
  h.font = { bold: true };
  for (const r of summaryRows) sum.addRow(r);
  sum.columns.forEach((c) => (c.width = 22));
  for (const [name, rows] of Object.entries(detailRows)) {
    const ws = wb.addWorksheet(name.slice(0, 31));
    const hh = ws.addRow(['Jenis', 'Data (ID)', 'Tanggal dibuat', 'Keterangan', 'Kolom', 'Versi panduan', 'Staging', 'Perubahan / kolom terisi', 'Kolom kosong']);
    hh.font = { bold: true };
    for (const r of rows) ws.addRow(r);
    ws.columns.forEach((c) => (c.width = 28));
    if (!rows.length) ws.addRow(['(tidak ada perbedaan)']);
  }
  await wb.xlsx.writeFile(path.join(ROOT, 'perbedaan-versi-data.xlsx'));
  for (const r of summaryRows) console.log(r.slice(0, 8).join(' | '));
  console.log('written data/extracts/snapshot-diff.json, data/extracts/perbedaan-versi-data.xlsx');
})();
