/**
 * Compare LEGACY extracts (data/extracts/legacy-*) with V2 extracts (data/extracts/v2-*).
 * Local files only; no network. Output (git-ignored): data/extracts/perbedaan-migrasi.xlsx and
 * diff-summary.json (counts only). Differences are LISTED for manual review; nothing is judged a bug here.
 *   npm run compare:extracts
 */
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { reconcileRecords } from '../src/reconciliation/record';
import { lelangMapping, orderMapping, type System } from '../src/reconciliation/legacy-v2-mappings';

type Row = Record<string, unknown>;
const DIR = path.resolve(__dirname, '..', 'data', 'extracts');
const rd = (n: string) => JSON.parse(fs.readFileSync(path.join(DIR, n), 'utf8')) as Row[];
const warnings: string[] = [];
const summary: Record<string, unknown> = { generatedAt: new Date().toISOString(), warnings };
const sheets: Array<{ name: string; headers: string[]; rows: unknown[][] }> = [];
const sumRows: unknown[][] = [];

const v2Orders = rd('v2-orders.json');
const v2Lelang = rd('v2-lelang.json');
const legacyMeta = (sys: string, list: string) => {
  const f = path.join(DIR, `legacy-${sys.toLowerCase()}-summary.json`);
  return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, 'utf8'))[list] as { infoTotal: number; rowsCollected: number } | undefined) : undefined;
};
const pick = (r: Row | undefined, ...k: string[]) => k.map((x) => (r ? r[x] ?? '' : ''));
/**
 * User clarification (2026-11-17): the legacy export migrated to V2 was taken on 2 Nov 2026, so legacy
 * records created after that date are expected to be absent from V2. Applied ONLY to legacy-only records
 * with a parsable creation date after the cutoff (end of 2 Nov, WIB).
 * Date basis: order = order creation date; Laut lelang = `Created`; Darat lelang has no creation date in
 * the list, so `tanggal_buka` (opening date) is used as a PROXY and flagged in the output.
 */
const CUTOFF = new Date('2026-11-02T23:59:59');
const parseDate = (v: unknown): Date | null => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/.exec(String(v ?? '').trim());
  return m ? new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4] ?? '00'}:${m[5] ?? '00'}:00`) : null;
};
const createdOf = (sys: string, entity: 'order' | 'lelang', r: Row): { date: Date | null; basis: string } =>
  entity === 'order'
    ? { date: parseDate(sys === 'LAUT' ? r.Tgl_Buat_Order : r.tanggal_order), basis: 'tanggal buat order' }
    : sys === 'LAUT'
      ? { date: parseDate(r.Created), basis: 'Created' }
      : { date: parseDate(r.tanggal_buka), basis: 'tanggal buka (proxy)' };
const pattern = (id: string) => (/^\d+$/.test(id) ? 'angka' : id.replace(/\d+$/, '') + '…');

for (const sys of ['LAUT', 'DARAT'] as System[]) {
  for (const entity of ['order', 'lelang'] as const) {
    const legacy = rd(`legacy-${sys.toLowerCase()}-${entity}.json`);
    const v2 = (entity === 'order' ? v2Orders : v2Lelang).filter((r) => r.legacySource === sys);
    const meta = legacyMeta(sys, entity);
    const complete = !!meta && meta.rowsCollected === meta.infoTotal;
    if (!complete) warnings.push(`Legacy ${sys} ${entity}: ekstrak tidak lengkap (${meta?.rowsCollected}/${meta?.infoTotal}); daftar "hanya di legacy" TIDAK dapat diandalkan`);
    const mapping = entity === 'order' ? orderMapping(sys) : lelangMapping(sys);
    const exclusions = legacy.flatMap((r) => {
      const c = createdOf(sys, entity, r);
      const k = mapping.legacyKey(r as never);
      return k && c.date && c.date > CUTOFF ? [{ key: k, reason: `dibuat setelah tanggal export legacy 2 Nov 2026 (dasar: ${c.basis}; klarifikasi user 2026-11-17)`, approved: true }] : [];
    });
    const res = reconcileRecords(legacy as never[], v2 as never[], mapping as never, exclusions);
    const lMap = new Map(legacy.map((r) => [mapping.legacyKey(r as never) ?? '', r]));
    const vMap = new Map(v2.map((r) => [mapping.v2Key(r as never) ?? '', r]));
    const onlyLegacy = res.items.filter((i) => i.status === 'MISSING');
    const onlyV2 = res.items.filter((i) => i.status === 'UNEXPLAINED_DIFFERENCE');
    const mism = res.items.filter((i) => i.status === 'MISMATCHED');
    const dup = res.items.filter((i) => i.status === 'DUPLICATE');
    const approved = res.items.filter((i) => i.status === 'APPROVED_EXCLUSION');
    sheets.push({ name: `${entity === 'order' ? 'Order' : 'Lelang'} ${sys} dibuat setelah 2 Nov`, headers: ['Kunci', 'Alasan'], rows: approved.map((i) => [i.key, i.note ?? '']) });
    summary[`${entity}_${sys}`] = { legacyRows: legacy.length, legacyInfoTotal: meta?.infoTotal ?? null, legacyComplete: complete, v2Rows: v2.length, ...res.summary };

    if (entity === 'order') {
      sheets.push({ name: `Order ${sys} hanya di legacy`, headers: ['Kunci', 'Nomor order', 'Nomor lelang', 'Status legacy', 'Tgl order'], rows: onlyLegacy.map((i) => [i.key, ...(sys === 'LAUT' ? pick(lMap.get(i.key!), 'ID_Order', 'Nomor_Lelang', 'Status', 'Tgl_Buat_Order') : pick(lMap.get(i.key!), 'nomor_order', 'nomor_lelang', 'status_order', 'tanggal_order'))]) });
      sheets.push({ name: `Order ${sys} hanya di V2`, headers: ['Kunci', 'Nomor order (legacyNo)', 'Kode order V2', 'Status V2', 'Dibuat'], rows: onlyV2.map((i) => [i.key, ...pick(vMap.get(i.key!), 'legacyNo', 'orderCode', 'status', 'createdAt')]) });
      sheets.push({ name: `Order ${sys} beda isi`, headers: ['Kunci', 'Nomor order', 'Kolom', 'Legacy', 'V2'], rows: mism.flatMap((i) => (i.fieldDiffs ?? []).map((d) => [i.key, String(vMap.get(i.key!)?.legacyNo ?? ''), d.field, String(d.legacy ?? ''), String(d.v2 ?? '')])) });
      const ct = new Map<string, number>();
      for (const i of res.items.filter((x) => x.status === 'MATCHED' || x.status === 'MISMATCHED')) {
        const l = lMap.get(i.key!)!;
        const v = vMap.get(i.key!)!;
        const k = `${sys === 'LAUT' ? `${l.Status} / ${l.status_order}` : l.status_order} => ${v.status}`;
        ct.set(k, (ct.get(k) ?? 0) + 1);
      }
      sheets.push({ name: `Order ${sys} status silang`, headers: ['Status legacy => status V2', 'Jumlah'], rows: [...ct.entries()].sort((a, b) => b[1] - a[1]) });
      const byField: Record<string, number> = {};
      for (const i of mism) for (const d of i.fieldDiffs ?? []) byField[d.field] = (byField[d.field] ?? 0) + 1;
      (summary[`${entity}_${sys}`] as Row).mismatchByField = byField;
    } else {
      sheets.push({ name: `Lelang ${sys} hanya di legacy`, headers: ['Kunci', 'Nomor lelang', 'Buka', 'Tutup'], rows: onlyLegacy.map((i) => [i.key, ...pick(lMap.get(i.key!), sys === 'LAUT' ? 'nomerlelang' : 'nomor_lelang', 'tanggal_buka', 'tanggal_tutup')]) });
      sheets.push({ name: `Lelang ${sys} hanya di V2`, headers: ['Kunci V2', 'Pola ID', 'Nomor lelang (legacyNo)', 'No lelang V2', 'Status V2'], rows: onlyV2.map((i) => [i.key, pattern(String(vMap.get(i.key!)?.legacyId ?? '')), ...pick(vMap.get(i.key!), 'legacyNo', 'noLelang', 'status')]) });
      sheets.push({ name: `Lelang ${sys} beda isi`, headers: ['Kunci', 'Kolom', 'Legacy', 'V2'], rows: mism.flatMap((i) => (i.fieldDiffs ?? []).map((d) => [i.key, d.field, String(d.legacy ?? ''), String(d.v2 ?? '')])) });
      // Penawaran (participation) totals over lelang that exist on both sides
      let legacyIkut = 0, v2Pen = 0, pairs = 0, legacyPeserta = 0, v2Peserta = 0;
      for (const i of res.items.filter((x) => x.status === 'MATCHED' || x.status === 'MISMATCHED')) {
        const l = lMap.get(i.key!)!;
        const v = vMap.get(i.key!)!;
        const m = /(\d+)\s*dari\s*(\d+)/.exec(String(l.bidder_ikut ?? ''));
        if (!m) continue;
        pairs++;
        legacyIkut += Number(m[1]); legacyPeserta += Number(m[2]);
        v2Pen += Number(v.jumlahPenawaran ?? 0); v2Peserta += Number(v.jumlahPeserta ?? 0);
      }
      (summary[`${entity}_${sys}`] as Row).penawaranTotals = { lelangPairs: pairs, legacyVendorIkut: legacyIkut, v2JumlahPenawaran: v2Pen, legacyVendorDiundang: legacyPeserta, v2JumlahPeserta: v2Peserta };
      const byFieldL: Record<string, number> = {};
      for (const i of mism) for (const d of i.fieldDiffs ?? []) byFieldL[d.field] = (byFieldL[d.field] ?? 0) + 1;
      (summary[`${entity}_${sys}`] as Row).mismatchByField = byFieldL;
      const pat: Record<string, number> = {};
      for (const i of onlyV2) { const p = pattern(String(vMap.get(i.key!)?.legacyId ?? '')); pat[p] = (pat[p] ?? 0) + 1; }
      (summary[`${entity}_${sys}`] as Row).v2OnlyByIdPattern = pat;
    }
    sumRows.push([entity === 'order' ? 'Order' : 'Lelang', sys, legacy.length, meta?.infoTotal ?? '', complete ? 'ya' : 'TIDAK', v2.length, res.summary.MATCHED, res.summary.MISMATCHED, onlyLegacy.length, approved.length, onlyV2.length, dup.length]);
  }
}

async function main() {
  const wb = new ExcelJS.Workbook();
  const put = (name: string, headers: string[], rows: unknown[][]) => {
    const ws = wb.addWorksheet(name.slice(0, 31));
    ws.addRow(headers).font = { bold: true };
    rows.forEach((r) => ws.addRow(r));
    ws.columns.forEach((c) => (c.width = 24));
    ws.views = [{ state: 'frozen', ySplit: 1 }];
  };
  put('Ringkasan', ['Entitas', 'Sistem', 'Baris legacy (terkumpul)', 'Total di UI legacy', 'Ekstrak lengkap?', 'Baris V2', 'Cocok kunci+isi', 'Kunci sama, isi beda', 'Hanya di legacy', 'Dibuat setelah 2 Nov (disetujui)', 'Hanya di V2', 'Duplikat'], [
    ...sumRows,
    [],
    ['Catatan: daftar ini untuk dicek manual. Tidak ada selisih yang diklasifikasi sebagai bug. Istilah status legacy dan V2 berbeda (lihat sheet "status silang").'],
    ...warnings.map((w) => ['PERINGATAN: ' + w]),
  ]);
  for (const s of sheets) put(s.name, s.headers, s.rows);
  const out = path.join(DIR, 'perbedaan-migrasi.xlsx');
  await wb.xlsx.writeFile(out);
  fs.chmodSync(out, 0o600);
  fs.writeFileSync(path.join(DIR, 'diff-summary.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 1));
  console.log(`written ${path.relative(process.cwd(), out)}`);
}
void main();
