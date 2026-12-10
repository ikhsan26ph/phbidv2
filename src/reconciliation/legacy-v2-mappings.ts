import type { KeyMapping } from './types';

/**
 * Key mappings between LEGACY (Laut/Darat admin lists) and V2 (GET /api/order, /api/lelang).
 * Verified 2026-11-17 against extracted data:
 *  - V2 order/lelang rows carry legacySource (LAUT|DARAT), legacyId, legacyNo.
 *  - Order: V2 legacyId == legacy Laut `ID` / Darat `decryptedID`; V2 legacyNo == legacy order number
 *    (`ID_Order` / `nomor_order`). Observed on the first rows of both systems (identical values).
 *  - Lelang: V2 legacyId == legacy `ID` for numeric ids; V2 legacyNo == legacy lelang number.
 *    V2 also contains lelang rows whose legacyId has a prefix (`td:`, `tmp:`); they are NOT legacy ids.
 */
export type System = 'LAUT' | 'DARAT';

export interface LegacyOrderRow { [k: string]: unknown }
export interface V2Row { legacySource?: string; legacyId?: string; legacyNo?: string; legacyNoLelang?: string | null; totalHarga?: string; jumlahPenawaran?: number; jumlahPeserta?: number; [k: string]: unknown }

const s = (v: unknown): string | null => (v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim());
const money = (v: unknown): number | null => {
  const d = String(v ?? '').replace(/[^0-9]/g, '');
  return d === '' ? null : Number(d);
};

const num = (v: unknown): number | null => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const participation = (v: unknown, i: 1 | 2): number | null => {
  const m = /(\d+)\s*dari\s*(\d+)/.exec(String(v ?? ''));
  return m ? Number(m[i]) : null;
};

export function orderMapping(sys: System): KeyMapping<LegacyOrderRow, V2Row> {
  const idKey = sys === 'LAUT' ? 'ID' : 'decryptedID';
  const noKey = sys === 'LAUT' ? 'ID_Order' : 'nomor_order';
  const lelangKey = sys === 'LAUT' ? 'Nomor_Lelang' : 'nomor_lelang';
  const priceKey = sys === 'LAUT' ? 'Harga' : 'harga';
  return {
    entity: `Order ${sys}`,
    verified: true,
    verificationEvidence: `identifier columns observed identical on sample rows (V2 legacyId/legacyNo vs legacy ${idKey}/${noKey}), 2026-11-17`,
    legacyKey: (r) => (s(r[idKey]) ? `${sys}:${s(r[idKey])}` : null),
    v2Key: (r) => (s(r.legacyId) ? `${r.legacySource}:${r.legacyId}` : null),
    fields: [
      { name: 'nomor order', legacy: (r) => s(r[noKey]), v2: (r) => s(r.legacyNo) },
      { name: 'nomor lelang', legacy: (r) => s(r[lelangKey]), v2: (r) => s(r.legacyNoLelang) },
      { name: 'harga (angka)', legacy: (r) => money(r[priceKey]), v2: (r) => money(r.totalHarga), normalize: (v) => v },
    ],
  };
}

export function lelangMapping(sys: System): KeyMapping<LegacyOrderRow, V2Row> {
  const noKey = sys === 'LAUT' ? 'nomerlelang' : 'nomor_lelang';
  return {
    entity: `Lelang ${sys}`,
    verified: true,
    verificationEvidence: 'V2 legacyId equals legacy ID and V2 legacyNo equals legacy lelang number on sample rows, 2026-11-17',
    legacyKey: (r) => (s(r.ID) ? `${sys}:${s(r.ID)}` : null),
    v2Key: (r) => (s(r.legacyId) ? `${r.legacySource}:${r.legacyId}` : null),
    fields: [
      { name: 'nomor lelang', legacy: (r) => s(r[noKey]), v2: (r) => s(r.legacyNo) },
      // legacy list column bidder_ikut = "<ikut> dari <diundang>" ; V2 list: jumlahPenawaran / jumlahPeserta
      { name: 'jumlah penawaran (vendor ikut)', legacy: (r) => participation(r.bidder_ikut, 1), v2: (r) => num(r.jumlahPenawaran), normalize: (v) => v },
      { name: 'jumlah peserta (vendor diundang)', legacy: (r) => participation(r.bidder_ikut, 2), v2: (r) => num(r.jumlahPeserta), normalize: (v) => v },
    ],
  };
}
