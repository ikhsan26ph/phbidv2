import type { AggregateInput } from './types';

/**
 * Migration baseline copied from PHBIDV2_Panduan_Uji_Rehearsal.pdf, section 2
 * ("Angka rekonsiliasi (sudah dicek tim teknis)"), dated 16 November 2026.
 *
 * These are DOCUMENT figures, NOT verified by this framework.
 * Exclusions are marked approved=false: the document explains them, but no BA/PO
 * approval has been confirmed.
 */
export const BASELINE_SOURCE = 'PHBIDV2_Panduan_Uji_Rehearsal.pdf §2 (16 Nov 2026)';

export const MIGRATION_BASELINE: AggregateInput[] = [
  {
    entity: 'Order',
    legacy: 4078,
    legacyBreakdown: [
      { source: 'legacy-1', count: 2601 },
      { source: 'legacy-2', count: 1477 },
    ],
    v2: 4077,
    exclusions: [
      { count: 1, reason: 'order dilewati: tidak punya organisasi shipper', approved: false, detailedPerRecord: false, reference: BASELINE_SOURCE },
    ],
    evidenceLevel: 'DOCUMENT_ONLY',
    sourceRef: BASELINE_SOURCE,
  },
  {
    entity: 'Invoice',
    legacy: 326,
    legacyBreakdown: [
      { source: 'legacy-1', count: 150 },
      { source: 'legacy-2', count: 176 },
    ],
    v2: 326,
    evidenceLevel: 'DOCUMENT_ONLY',
    sourceRef: BASELINE_SOURCE,
  },
  {
    entity: 'Biaya tambahan',
    legacy: 284,
    legacyBreakdown: [
      { source: 'legacy-1', count: 116 },
      { source: 'legacy-2', count: 168 },
    ],
    v2: 284,
    evidenceLevel: 'DOCUMENT_ONLY',
    sourceRef: BASELINE_SOURCE,
  },
  {
    entity: 'Lelang',
    legacy: 2958,
    legacyBreakdown: [
      { source: 'legacy-1', count: 1843 },
      { source: 'legacy-2', count: 1115 },
    ],
    v2: 2909,
    exclusions: [{ count: 49, reason: 'tidak dimigrasi; alasan belum dirinci per baris', approved: false, detailedPerRecord: false, reference: BASELINE_SOURCE }],
    evidenceLevel: 'DOCUMENT_ONLY',
    sourceRef: BASELINE_SOURCE,
  },
  {
    entity: 'Penawaran',
    legacy: 3901,
    legacyBreakdown: [
      { source: 'legacy-1', count: 2137 },
      { source: 'legacy-2', count: 1764 },
    ],
    v2: 3336,
    exclusions: [
      {
        count: 565,
        reason: 'tidak dimigrasi (penawaran custom order dan non-transporter); belum dirinci',
        approved: false,
        detailedPerRecord: false,
        reference: BASELINE_SOURCE,
      },
    ],
    evidenceLevel: 'DOCUMENT_ONLY',
    sourceRef: BASELINE_SOURCE,
  },
];

/**
 * V2-only figures from the document (no legacy count given in the document).
 * Document note: "sama dengan dry run sebelumnya" — previous dry-run figures are not in the document.
 */
export const V2_ONLY_BASELINE: Array<{ entity: string; darat: number; laut: number; note: string }> = [
  { entity: 'Penugasan', darat: 1042, laut: 734, note: 'sama dengan dry run sebelumnya (angka dry run tidak tercantum)' },
  { entity: 'Tracking stop', darat: 4288, laut: 4638, note: 'sama dengan dry run sebelumnya (angka dry run tidak tercantum)' },
];

/**
 * NOTE on breakdown labels: the document shows "2.601 + 1.477" etc. without stating
 * which figure is Darat and which is Laut. They are labelled legacy-1 / legacy-2
 * until confirmed (see docs/blockers-and-questions.md).
 */

/** Section 4 of the document: known differences / items not migrated. */
export const DOCUMENTED_NON_MIGRATED: Array<{ item: string; figure?: string }> = [
  { item: 'Kode akses penugasan', figure: '265' },
  { item: 'Baris Cek Point', figure: '345' },
  { item: 'Path foto tracking', figure: '3.471' },
  { item: 'Riwayat ganti bidder', figure: '45' },
  { item: 'Nomor invoice kembar diberi akhiran; nomor asli di kolom legacyNo', figure: '59' },
  { item: 'Baris arsip (GPS dan tanpa-gerak) tidak terhubung ke order', figure: '90.644' },
  { item: 'Petugas (pengurus) tidak menjadi User; nama dan WhatsApp disalin ke penugasan' },
  { item: 'File unggahan belum dipindahkan (tidak ada folder unggahan lama di mesin migrasi)' },
  { item: 'Belum ada uji klik di browser sebelumnya; hasil dokumen berasal dari API dan database' },
];
