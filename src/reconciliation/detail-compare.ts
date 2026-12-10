/**
 * Order detail comparison LEGACY (Laut/Darat detail page) vs V2 (order detail page). Pure functions only:
 * page text -> flat fields -> mapped comparisons. Used by tests/migration/detail-compare.spec.ts.
 *
 * Field keys are "SECTION/Group/Label" (group = "Pickup 1", "Drop Off 2", "Bongkar 1", "Kontainer 3", ... or "-").
 * A value of "-" or "" counts as empty.
 */
export type Fields = Record<string, string[]>;
/** SAMA_PEMETAAN = differs literally but matches the legacy->V2 organisation mapping (data/extracts/vendor-mapping.json). */
export type CompareResult = 'SAMA' | 'SAMA_PEMETAAN' | 'BEDA' | 'KOSONG_DI_V2' | 'KOSONG_DI_LEGACY' | 'KEDUANYA_KOSONG';
export const COMPARE_RESULTS: CompareResult[] = ['SAMA', 'SAMA_PEMETAAN', 'BEDA', 'KOSONG_DI_V2', 'KOSONG_DI_LEGACY', 'KEDUANYA_KOSONG'];
/** old legacy name (any case) -> V2 organisation name, per system */
export type OrgMapping = Record<string, string>;

export const LEGACY_SECTIONS = ['DETAIL PEMESAN', 'DETAIL ORDER', 'PEMUATAN BARANG', 'PENERIMA BARANG', 'DATA MUATAN', 'KENDARAAN', 'PELAYARAN', 'RUTE', 'HARGA PENGIRIMAN', 'HARGA', 'BIAYA LAYANAN', 'DATA TRACKING', 'DATA UNIT', 'DOKUMEN'];
const LEGACY_GROUP = /^(Pickup \d+|Drop Off \d+|ARMADA \d+|KONTAINER \d+|Kontainer \d+|Armada \d+)$/;
export const V2_SECTIONS = ['Jenis Pengiriman dan Rute', 'Data Pengirim', 'Data Penerima', 'Data Barang', 'Vendor dan Harga', 'Jadwal Kapal', 'Kapal Connecting'];
const V2_GROUP = /^(Muat \d+|Pickup \d+|Bongkar \d+|Kontainer \d+|Armada \d+)$/;
/** V2 labels rendered as "label / value" on two lines without ":" (grids) */
const V2_GRID = ['Jenis Jadwal Kapal', 'Pelayaran', 'Nama Kapal', 'Voyage', 'Open Stack', 'Closing Time', 'Berangkat (ETD)', 'Tiba (ETA)', 'Harga DPP', 'Total Harga'];

const clean = (x: string) => x.replace(/[ \u00a0\r\f\v]+/g, ' ').replace(/ *\t */g, '\t').trim();
const flat = (x: string) => x.replace(/\s+/g, ' ').trim();
export const isEmpty = (v: string | undefined) => v === undefined || flat(v) === '' || flat(v) === '-' || /^Rp\.?$/.test(flat(v));

function add(f: Fields, k: string, v: string) {
  (f[k] ??= []).push(k.endsWith('/#row') ? clean(v) : flat(v));
}
/** key = section/group/label; labels may contain "/" ("Kota / Kab."), sections and groups never do */
export function splitKey(k: string): [string, string, string] {
  const a = k.indexOf('/');
  const b = k.indexOf('/', a + 1);
  return [k.slice(0, a), k.slice(a + 1, b), k.slice(b + 1)];
}

/** Legacy detail page text (panels expanded) -> fields. */
export function parseLegacy(text: string): Fields {
  const lines = text.split('\n').map(clean).filter(Boolean);
  const f: Fields = {};
  const start = lines.findIndex((x) => x === 'DETAIL PEMESAN');
  let sec = '-';
  let grp = '-';
  let pemesan = 0;
  for (let i = Math.max(0, start); i < lines.length; i++) {
    const x = lines[i];
    if (/^©/.test(x)) break;
    if (LEGACY_SECTIONS.includes(x)) { sec = x; grp = '-'; pemesan = 0; continue; }
    if (LEGACY_GROUP.test(x)) { grp = x.replace(/^(ARMADA|KONTAINER)/, (m) => m[0] + m.slice(1).toLowerCase()); continue; }
    if (/^(.+?) : (.+)$/.test(x) && /^[A-Z][a-zA-Z ]+ : /.test(x) && !x.includes('\t')) {
      // status banner "Order Baru : Shipper berhasil ..." and "Lelang : X" on one line
      const [, l, v] = /^(.+?) : (.+)$/.exec(x)!;
      if (sec === 'DETAIL ORDER' && !f['DETAIL ORDER/-/Status']) add(f, 'DETAIL ORDER/-/Status', l);
      else add(f, `${sec}/${grp}/${l}`, v);
      continue;
    }
    if (lines[i + 1] === ':') { add(f, `${sec}/${grp}/${x}`, lines[i + 2] ?? ''); i += 2; continue; }
    if (x.includes('\t')) { if (!/Jenis Muatan|^Deskripsi Penanganan|^Total Berat/.test(x)) add(f, `${sec}/${grp}/#row`, x); continue; }
    if (sec === 'DETAIL PEMESAN') { add(f, `DETAIL PEMESAN/-/${['Nama', 'Email', 'Perusahaan', 'Kota', 'Alamat'][pemesan] ?? `baris ${pemesan + 1}`}`, x); pemesan++; continue; }
    if (sec === 'KENDARAAN' && !f['KENDARAAN/-/Kendaraan']) { add(f, 'KENDARAAN/-/Kendaraan', x); continue; }
    if (sec === 'PELAYARAN' && !f['PELAYARAN/-/Kapal']) { add(f, 'PELAYARAN/-/Kapal', x); continue; }
    if (/^Kapal (Connecting|Direct|Transit)/i.test(x)) { add(f, 'PELAYARAN/-/Jenis Jadwal', x); continue; }
    if (/^(HARGA PENGIRIMAN|HARGA)$/.test(sec) && lines[i - 1] === 'Info Harga') { add(f, `${sec}/-/Vendor`, x); continue; }
    if (sec === 'RUTE' && /^[A-Z]{3}$/.test(x) && lines[i + 1]) { add(f, 'RUTE/-/Pelabuhan', lines[i + 1]); continue; }
  }
  return f;
}

/** V2 order detail page text -> fields. `barangCells` = cells read from goods tables ("Nama Barang" column etc.). */
export function parseV2(text: string, barangCells: { nama: string[]; kemasan: string[]; berat: string[] } = { nama: [], kemasan: [], berat: [] }): Fields {
  const lines = text.split('\n').map(clean).filter(Boolean);
  const f: Fields = {};
  let sec = '-';
  let grp = '-';
  const start = lines.findIndex((x) => /^No\. Lelang:|^Jenis Pengiriman dan Rute$/.test(x));
  for (let i = Math.max(0, start); i < lines.length; i++) {
    const x = lines[i];
    if (x.startsWith('No. Lelang:')) { add(f, 'Header/-/No. Lelang', x.slice('No. Lelang:'.length)); continue; }
    if (V2_SECTIONS.includes(x)) { sec = x; grp = '-'; continue; }
    if (V2_GROUP.test(x)) { grp = x; continue; }
    if (lines[i + 1] === ':') { add(f, `${sec}/${grp}/${x}`, lines[i + 2] ?? ''); i += 2; continue; }
    if (lines[i + 1]?.startsWith(': ')) { add(f, `${sec}/${grp}/${x}`, lines[i + 1].slice(2)); i += 1; continue; }
    if (V2_GRID.includes(x) && lines[i + 1] !== undefined) { add(f, `${sec}/-/${x}`, lines[i + 1]); i += 1; continue; }
  }
  f['_page/-/text'] = [flat(text)];
  for (const v of barangCells.nama) add(f, 'Data Barang/-/Nama Barang (tabel)', v);
  for (const v of barangCells.kemasan) add(f, 'Data Barang/-/Kemasan (tabel)', v);
  for (const v of barangCells.berat) add(f, 'Data Barang/-/Berat (tabel)', v);
  return f;
}

/** values of all keys matching section/label (any group) */
export function pick(f: Fields, section: string | RegExp, label: string | RegExp): string[] {
  const out: string[] = [];
  for (const [k, vs] of Object.entries(f)) {
    const [s, , l] = splitKey(k);
    const sOk = typeof section === 'string' ? section === '*' || s === section : section.test(s);
    const lOk = typeof label === 'string' ? l === label : label.test(l);
    if (sOk && lOk) out.push(...vs);
  }
  return out.filter((v) => !isEmpty(v));
}

export const norm = (v: string) => v.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();
const num = (v: string) => { const d = v.replace(/,\d{1,2}$/, '').replace(/[^\d]/g, ''); return d ? String(Number(d)) : ''; };
const date = (v: string) => { const m = /(\d{2})\/(\d{2})\/(\d{4})(?:[ ,]+(\d{2})[.:](\d{2}))?/.exec(v); return m ? `${m[3]}-${m[2]}-${m[1]}${m[4] ? ` ${m[4]}:${m[5]}` : ''}` : norm(v); };
const textEq = (a: string, b: string) => { const x = norm(a); const y = norm(b); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };

export interface FieldRule { name: string; legacy: (f: Fields) => string[]; v2: (f: Fields) => string[]; kind: 'text' | 'number' | 'date' | 'count' | 'set' | 'contains' | 'presence'; only?: 'laut' | 'darat'; orgMapped?: boolean }
const L = (s: string | RegExp, l: string | RegExp) => (f: Fields) => pick(f, s, l);
const V = L;
const groups = (f: Fields, section: string, re: RegExp) => [...new Set(Object.keys(f).filter((k) => k.startsWith(`${section}/`) && re.test(splitKey(k)[1])).map((k) => splitKey(k)[1]))];

export const RULES: FieldRule[] = [
  { name: 'Nomor order', legacy: L('DETAIL ORDER', 'Nomor Order'), v2: V('Jenis Pengiriman dan Rute', 'No. Order Lama'), kind: 'text' },
  { name: 'Tanggal buat order', legacy: L('DETAIL ORDER', 'Tanggal Buat Order'), v2: V('Jenis Pengiriman dan Rute', 'Tanggal Dibuat'), kind: 'date' },
  { name: 'Tanggal permintaan muat', legacy: L('DETAIL ORDER', 'Permintaan Muat'), v2: V('Vendor dan Harga', 'Tanggal Permintaan Muat'), kind: 'date' },
  { name: 'Lelang (nomor lama)', legacy: (f) => [...pick(f, 'RUTE', 'Lelang'), ...pick(f, 'HARGA', 'Lelang')], v2: V('Jenis Pengiriman dan Rute', 'No. Lelang Lama'), kind: 'text' },
  // legacy order-level description: does the text appear ANYWHERE on the V2 detail page? (V2 lists item names per unit)
  { name: 'Deskripsi umum barang (tampil di V2?)', legacy: L('DETAIL ORDER', 'Deskripsi Umum Barang'), v2: (f) => { const d = pick(f, '_page', 'text')[0] ?? ''; return d ? [d] : []; }, kind: 'contains' },
  { name: 'Barang di V2 (nama/deskripsi)', legacy: L('DETAIL ORDER', 'Deskripsi Umum Barang'), v2: (f) => [...pick(f, 'Data Barang', 'Deskripsi Barang'), ...pick(f, 'Data Barang', /^Nama Barang/)], kind: 'presence' },
  { name: 'Jenis muatan (rincian)', legacy: (f) => pick(f, 'DATA MUATAN', '#row').map((r) => { const c = r.split('\t'); return c.length >= 5 ? c[1] : c[0]; }), v2: (f) => [...pick(f, 'Data Barang', /^Nama Barang/), ...pick(f, 'Data Barang', 'Deskripsi Barang')], kind: 'set' },
  { name: 'Kemasan muatan', legacy: (f) => pick(f, 'DATA MUATAN', '#row').map((r) => { const c = r.split('\t'); return c.length >= 5 ? c[2] : c[1]; }), v2: (f) => [...pick(f, 'Data Barang', /^Kemasan/)], kind: 'set' },
  { name: 'PIC pengirim / pemuatan', legacy: L('PEMUATAN BARANG', 'PIC Pemuatan'), v2: V('Data Pengirim', 'PIC Pengirim'), kind: 'set' },
  { name: 'Nama pengirim', legacy: L('DETAIL PEMESAN', 'Perusahaan'), v2: V('Data Pengirim', 'Pengirim'), kind: 'set' },
  { name: 'Kota asal', legacy: L('PEMUATAN BARANG', 'Kota / Kab.'), v2: V('Data Pengirim', 'Kota/Kab. Asal'), kind: 'set' },
  { name: 'Alamat asal', legacy: L('PEMUATAN BARANG', 'Alamat Pemuatan Barang'), v2: V('Data Pengirim', 'Alamat Asal'), kind: 'set' },
  { name: 'Jumlah titik muat', legacy: (f) => [String(Math.max(1, groups(f, 'PEMUATAN BARANG', /^Pickup/).length))], v2: (f) => [String(Math.max(1, groups(f, 'Data Pengirim', /^(Muat|Pickup)/).length))], kind: 'count' },
  { name: 'Penerima', legacy: L('PENERIMA BARANG', 'Nama / Perusahaan'), v2: V('Data Penerima', 'Penerima'), kind: 'set' },
  { name: 'PIC penerima', legacy: L('PENERIMA BARANG', 'PIC Penerimaan'), v2: V('Data Penerima', 'PIC Penerima'), kind: 'set' },
  { name: 'Kota tujuan', legacy: L('PENERIMA BARANG', 'Kota / Kab.'), v2: V('Data Penerima', 'Kota/Kab. Tujuan'), kind: 'set' },
  { name: 'Alamat tujuan', legacy: L('PENERIMA BARANG', 'Alamat Penerimaan Barang'), v2: V('Data Penerima', 'Alamat Tujuan'), kind: 'set' },
  { name: 'Jumlah titik bongkar', legacy: (f) => [String(Math.max(pick(f, 'PENERIMA BARANG', 'Nama / Perusahaan').length ? 1 : 0, groups(f, 'PENERIMA BARANG', /^Drop Off/).length))], v2: (f) => [String(Math.max(pick(f, 'Data Penerima', 'Penerima').length ? 1 : 0, groups(f, 'Data Penerima', /^Bongkar/).length))], kind: 'count' },
  { name: 'Vendor / transporter', legacy: L(/^HARGA/, 'Vendor'), v2: V('Vendor dan Harga', 'Vendor'), kind: 'text', orgMapped: true },
  { name: 'Harga satuan', legacy: L(/^HARGA/, 'Harga Satuan'), v2: V('Vendor dan Harga', 'Harga'), kind: 'number' },
  { name: 'Jumlah dipesan (unit)', legacy: L(/^HARGA/, 'Jumlah Dipesan'), v2: (f) => [...pick(f, 'Jenis Pengiriman dan Rute', 'Jumlah Kontainer'), ...pick(f, 'Jenis Pengiriman dan Rute', 'Jumlah Armada')], kind: 'number' },
  { name: 'Total harga', legacy: (f) => [...pick(f, /^HARGA/, 'Total Harga Pengiriman'), ...pick(f, /^HARGA/, 'Total Harga')], v2: (f) => [...pick(f, 'Vendor dan Harga', 'Harga DPP'), ...pick(f, 'Vendor dan Harga', 'Total Harga')], kind: 'number' },
  { name: 'Jenis kontainer', legacy: L(/^HARGA/, 'Jenis'), v2: V('Jenis Pengiriman dan Rute', 'Jenis Kontainer'), kind: 'text', only: 'laut' },
  { name: 'Kapal', legacy: L('PELAYARAN', 'Kapal'), v2: V('Jadwal Kapal', 'Nama Kapal'), kind: 'text', only: 'laut' },
  { name: 'Voyage', legacy: L('PELAYARAN', 'Voyage'), v2: V('Jadwal Kapal', 'Voyage'), kind: 'text', only: 'laut' },
  { name: 'Closing', legacy: L('PELAYARAN', 'Closing'), v2: V('Jadwal Kapal', 'Closing Time'), kind: 'date', only: 'laut' },
  // legacy shows "Kapal Connecting Nx" only for connecting schedules; a PELAYARAN block without it = direct
  { name: 'Jenis jadwal kapal', legacy: (f) => { const j = pick(f, 'PELAYARAN', 'Jenis Jadwal'); return j.length ? j : pick(f, 'PELAYARAN', 'Kapal').length ? ['Direct'] : []; }, v2: V('Jadwal Kapal', 'Jenis Jadwal Kapal'), kind: 'text', only: 'laut' },
  { name: 'Pelabuhan asal/tujuan', legacy: L('RUTE', 'Pelabuhan'), v2: (f) => [...pick(f, 'Jenis Pengiriman dan Rute', 'Pelabuhan Asal'), ...pick(f, 'Jenis Pengiriman dan Rute', 'Pelabuhan Tujuan')], kind: 'set', only: 'laut' },
  { name: 'Jenis armada / kendaraan', legacy: L('KENDARAAN', 'Kendaraan'), v2: V('Jenis Pengiriman dan Rute', 'Jenis Armada'), kind: 'text', only: 'darat' },
];

export interface Comparison { field: string; result: CompareResult; legacy: string; v2: string }

export function compareFields(legacy: Fields, v2: Fields, sys: 'laut' | 'darat', orgMap?: OrgMapping): Comparison[] {
  const mapped = orgMap ? Object.fromEntries(Object.entries(orgMap).map(([k, v]) => [norm(k), v])) : {};
  const out: Comparison[] = [];
  for (const r of RULES) {
    if (r.only && r.only !== sys) continue;
    const a = r.legacy(legacy).filter((v) => !isEmpty(v));
    const b = r.v2(v2).filter((v) => !isEmpty(v));
    const show = (x: string[]) => [...new Set(x)].join(' | ').slice(0, 300);
    let result: CompareResult;
    if (!a.length && !b.length) result = 'KEDUANYA_KOSONG';
    else if (!b.length) result = 'KOSONG_DI_V2';
    else if (!a.length) result = 'KOSONG_DI_LEGACY';
    else if (r.kind === 'contains') result = a.every((x) => norm(b[0]).includes(norm(x))) ? 'SAMA' : 'KOSONG_DI_V2';
    else if (r.kind === 'presence') result = 'SAMA';
    else if (r.kind === 'number') result = a.map(num).some((x) => b.map(num).includes(x)) ? 'SAMA' : 'BEDA';
    else if (r.kind === 'count') result = a[0] === b[0] ? 'SAMA' : 'BEDA';
    else if (r.kind === 'date') result = a.map(date).some((x) => b.map(date).some((y) => y === x || y.startsWith(x) || x.startsWith(y))) ? 'SAMA' : 'BEDA';
    else if (r.kind === 'set') {
      const ua = [...new Set(a.map(norm))];
      const ub = [...new Set(b.map(norm))];
      result = ua.every((x) => ub.some((y) => textEq(x, y))) ? 'SAMA' : 'BEDA';
    } else result = a.some((x) => b.some((y) => textEq(x, y))) ? 'SAMA' : 'BEDA';
    if (result === 'BEDA' && r.orgMapped && a.some((x) => mapped[norm(x)] && b.some((y) => textEq(mapped[norm(x)], y)))) result = 'SAMA_PEMETAAN';
    out.push({ field: r.name, result, legacy: show(a), v2: r.kind === 'contains' ? (result === 'SAMA' ? '(teks ditemukan di halaman V2)' : '(teks tidak ditemukan di halaman V2)') : show(b) });
  }
  return out;
}
