import { test, expect } from '../../src/fixtures/test';
import { addFinding, block, declareStatus, tagTest } from '../../src/fixtures/status';
import { MIGRATION_BASELINE, V2_ONLY_BASELINE, BASELINE_SOURCE } from '../../src/reconciliation/baseline';
import { reconcileAggregate } from '../../src/reconciliation/aggregate';
import { V2_COUNT_QUERIES } from '../../src/reconciliation/count-queries';
import { getDbConfig } from '../../src/config/env';
import { createPgFactory, ReadOnlyDb } from '../../src/db/readonly-db';
import type { ReconciliationRow } from '../../src/reporting/report-model';
import { ATT } from '../../src/reporting/annotations';
import { describeSnapshot, loadSnapshotDiff, snapshotEntity, SNAPSHOT_ENTITY } from '../../src/reconciliation/snapshot-diff';
import fs from 'node:fs';
import path from 'node:path';

let db: ReadOnlyDb | undefined;
async function getDb(): Promise<ReadOnlyDb | undefined> {
  const cfg = getDbConfig();
  if (!cfg) return undefined;
  if (!db) db = new ReadOnlyDb(await createPgFactory(cfg), { requireSelectOnly: cfg.requireSelectOnly });
  return db;
}

test.afterAll(async () => {
  await db?.close();
});

/** V2 counts measured through the UI's own GET endpoints (tests/migration/v2-extract.spec.ts). Used when no DB is available. */
function apiMeasured(entity: string): { value: number; note: string; extractedAt: string } | undefined {
  const f = path.resolve(__dirname, '..', '..', 'data', 'extracts', 'v2-summary.json');
  if (!fs.existsSync(f)) return undefined;
  const s = JSON.parse(fs.readFileSync(f, 'utf8'));
  const e = entity === 'Order' ? s.order : entity === 'Lelang' ? s.lelang : entity === 'Invoice' ? s.invoice : undefined;
  if (!e || typeof e.metaTotalData !== 'number') return undefined;
  const split = Object.entries((e.bySource ?? e.byServiceType ?? {}) as Record<string, number>).map(([k, v]) => `${k} ${v}`).join(', ');
  return { value: e.metaTotalData, note: `V2 measured via ${s.source}; split: ${split}`, extractedAt: s.extractedAt };
}

const slug = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, '-');

test.describe('Migration reconciliation — aggregate', () => {
  for (const base of MIGRATION_BASELINE) {
    test(`MIG-AGG-${slug(base.entity)} ${base.entity} count`, async ({}, info) => {
      tagTest(info, `MIG-AGG-${slug(base.entity)}`, { module: `Migrasi / ${base.entity}`, layers: ['DB'] });
      const docResult = reconcileAggregate(base);

      if (docResult.status === 'UNEXPLAINED_DIFFERENCE') {
        addFinding(info, {
          rootCauseKey: `migration-diff-${base.entity.toLowerCase()}`,
          classification: 'MIGRATION_DIFFERENCE_PENDING',
          title: `${base.entity}: selisih legacy ${base.legacy} vs V2 ${base.v2} (= ${docResult.difference}) belum disetujui/dirinci`,
          actual: docResult.notes.join(' '),
          expected: 'Setiap selisih memiliki alasan per baris yang disetujui BA/PO (approved exclusion)',
          references: [`MIG-AGG-${slug(base.entity)}`],
          source: 'document',
          notes: BASELINE_SOURCE,
        });
      }

      const row: ReconciliationRow = { ...docResult, measurementStatus: 'NOT_MEASURED', measuredV2: null };
      const attach = () => info.attach(ATT.reconciliation, { body: JSON.stringify([row]), contentType: 'application/json' });

      const viaApi = apiMeasured(base.entity);
      if (viaApi) {
        row.measuredV2 = viaApi.value;
        row.measurementStatus = 'MEASURED';
        row.notes.push(viaApi.note + ` (extracted ${viaApi.extractedAt}). DB not available; legacy side still DOCUMENT_ONLY.`);
        row.measurementNote = viaApi.value === base.v2 ? 'Measured V2 count equals document figure.' : `Measured V2 count (${viaApi.value}) differs from document (${base.v2}).`;
        if (viaApi.value === base.v2) {
          await attach();
          declareStatus(info, 'PASSED', `V2 ${base.entity} = ${viaApi.value} (API) = dokumen. Legacy side is compared per record in MIG-REC-*; aggregate status from document figures: ${docResult.status}.`);
          return;
        }
        // Two references (user 2026-11-23): guide figure AND the record-level "versi panduan" vs staging comparison.
        const snap = snapshotEntity(loadSnapshotDiff(), base.entity);
        const why = snap ? describeSnapshot(snap, 10) : 'Perbandingan per data belum tersedia (npm run compare:snapshots).';
        row.notes.push(`Penjelasan selisih terhadap dokumen: ${why}`);
        await attach();
        const explained = !!snap && base.v2 !== null && snap.difference === viaApi.value - base.v2 && snap.explainedByNewerSnapshot === true;
        if (explained) {
          declareStatus(info, 'PARTIAL', `V2 ${base.entity} terukur ${viaApi.value}, dokumen ${base.v2}: selisih ${viaApi.value - (base.v2 ?? 0)} seluruhnya data yang dibuat setelah export legacy (beda versi data, bukan kehilangan data). ${why}`);
          return;
        }
        addFinding(info, {
          rootCauseKey: `migration-count-vs-guide-${base.entity.toLowerCase()}`, classification: 'MIGRATION_DIFFERENCE_PENDING',
          title: `${base.entity}: jumlah V2 terukur (${viaApi.value}) berbeda dari dokumen (${base.v2}) dan tidak seluruhnya dijelaskan oleh data baru setelah export`,
          expected: `${base.entity} V2 = ${base.v2} (dokumen §2), atau selisih seluruhnya data baru setelah export`, actual: why,
          references: [`MIG-AGG-${slug(base.entity)}`, `MIG-VER-${slug(base.entity)}`], source: 'runtime',
        });
        expect.soft(viaApi.value, `V2 ${base.entity} count vs document`).toBe(base.v2);
        declareStatus(info, 'PASSED', `V2 ${base.entity} = ${viaApi.value} (API), dokumen ${base.v2}. ${why}`);
        return;
      }

      const query = V2_COUNT_QUERIES.find((q) => q.entity === base.entity && q.verified && q.verificationEvidence.trim());
      const database = await getDb();
      const reasons: string[] = [];
      if (!database) reasons.push('DB SELECT-only account not configured (DB_HOST/DB_USER/DB_PASSWORD/DB_NAME)');
      if (!query) reasons.push(`no verified V2 count query for ${base.entity} (V2 schema not yet inspected)`);
      if (reasons.length) {
        row.measurementNote = reasons.join('; ');
        await attach();
        block(info, reasons.join(' | '));
      }

      const rows = await database!.select<{ count: string | number }>(query!.sql);
      const measured = Number(rows[0]?.count);
      row.measuredV2 = measured;
      row.measurementStatus = 'MEASURED';
      row.measurementNote = measured === base.v2 ? 'Measured V2 count equals document figure.' : `Measured V2 count (${measured}) differs from document (${base.v2}).`;
      await attach();
      if (measured !== base.v2) {
        addFinding(info, {
          rootCauseKey: `migration-v2-count-drift-${base.entity.toLowerCase()}`,
          classification: 'INCONCLUSIVE',
          title: `${base.entity}: jumlah V2 terukur berbeda dari angka dokumen`,
          actual: `terukur ${measured}`,
          expected: `dokumen ${base.v2}`,
          references: [`MIG-AGG-${slug(base.entity)}`],
          source: 'runtime',
          notes: 'Bisa karena query/scope berbeda, data berubah sejak dokumen, atau ETL ulang. Perlu investigasi sebelum dianggap defect.',
        });
      }
      expect(measured, `V2 ${base.entity} count vs document`).toBe(base.v2);
      declareStatus(info, 'PASSED', row.measurementNote);
    });
  }

  for (const v of V2_ONLY_BASELINE) {
    test(`MIG-AGG-${slug(v.entity)} ${v.entity} count (V2 only)`, async ({}, info) => {
      tagTest(info, `MIG-AGG-${slug(v.entity)}`, { module: `Migrasi / ${v.entity}`, layers: ['DB'] });
      const row: ReconciliationRow = {
        entity: `${v.entity} (darat ${v.darat} / laut ${v.laut})`,
        legacy: null,
        v2: v.darat + v.laut,
        difference: null,
        status: 'UNABLE_TO_VALIDATE',
        approvedExcluded: 0,
        documentedUnapproved: 0,
        unexplained: null,
        evidenceLevel: 'DOCUMENT_ONLY',
        sourceRef: BASELINE_SOURCE,
        notes: ['Legacy count not stated in document.', v.note],
        measurementStatus: 'NOT_MEASURED',
        measuredV2: null,
        measurementNote: 'No legacy figure and no verified V2 query.',
      };
      // Penugasan: distinct penugasanId of GET /api/penugasan-tracking (admin), split by order code prefix (added 2026-11-19)
      const f = path.resolve(__dirname, '..', '..', 'data', 'extracts', 'v2-summary.json');
      const pen = v.entity === 'Penugasan' && fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')).penugasan : undefined;
      if (pen && typeof pen.distinctPenugasanId === 'number') {
        const d = pen.bySource?.DARAT ?? null;
        const l = pen.bySource?.LAUT ?? null;
        row.measurementStatus = 'MEASURED';
        row.measuredV2 = pen.distinctPenugasanId;
        const psnap = snapshotEntity(loadSnapshotDiff(), 'Penugasan');
        row.measurementNote = `V2 measured via GET /api/penugasan-tracking (admin): ${pen.trackingRows} baris tracking, ${pen.distinctPenugasanId} penugasan unik (darat ${d} / laut ${l}); dokumen ${v.darat + v.laut} (darat ${v.darat} / laut ${v.laut}).${psnap ? ` Perbandingan versi data: ${describeSnapshot(psnap, 10)}` : ''}`;
        await info.attach(ATT.reconciliation, { body: JSON.stringify([row]), contentType: 'application/json' });
        if (pen.distinctPenugasanId !== v.darat + v.laut || d !== v.darat || l !== v.laut) {
          addFinding(info, {
            rootCauseKey: 'migration-v2-penugasan-count', classification: 'MIGRATION_DIFFERENCE_PENDING',
            title: `Penugasan V2 terukur lewat GET (${pen.distinctPenugasanId}: darat ${d} / laut ${l}) berbeda dari angka dokumen (${v.darat + v.laut}: darat ${v.darat} / laut ${v.laut})`,
            expected: `Penugasan V2 = ${v.darat + v.laut} (dokumen §2)`, actual: row.measurementNote, references: [`MIG-AGG-${slug(v.entity)}`], source: 'runtime',
            notes: 'Daftar Penugasan & Tracking admin bisa saja tidak memuat semua penugasan (mis. penugasan tanpa baris tracking); perlu konfirmasi sumber angka dokumen.',
          });
        }
        expect.soft(pen.distinctPenugasanId, 'V2 penugasan (distinct penugasanId) vs document').toBe(v.darat + v.laut);
        declareStatus(info, 'PASSED', row.measurementNote + ' Sisi legacy tidak ada di dokumen.');
        return;
      }
      await info.attach(ATT.reconciliation, { body: JSON.stringify([row]), contentType: 'application/json' });
      block(info, 'legacy figure not in document; V2 schema/count query not verified; DB access not configured');
    });
  }
});

/** Output of `npm run compare:extracts` (local files built from legacy UI + V2 GET API). */
function diffSummary(): Record<string, Record<string, unknown>> | undefined {
  const f = path.resolve(__dirname, '..', '..', 'data', 'extracts', 'diff-summary.json');
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : undefined;
}

test.describe('Migration — versi data (versi panduan vs staging)', () => {
  for (const guideEntity of Object.keys(SNAPSHOT_ENTITY)) {
    test(`MIG-VER-${slug(guideEntity)} ${guideEntity}: versi panduan vs staging per data`, async ({}, info) => {
      tagTest(info, `MIG-VER-${slug(guideEntity)}`, { module: `Migrasi / ${guideEntity}`, layers: ['API'] });
      const d = loadSnapshotDiff();
      if (!d) block(info, 'snapshot-diff.json belum ada (npm run extract:v2 lalu npm run compare:snapshots)');
      const e = snapshotEntity(d, guideEntity);
      if (!e) block(info, `tidak ada data perbandingan untuk ${guideEntity} (file ekstrak salah satu versi tidak ada)`);
      const text = describeSnapshot(e!, 15);
      await info.attach(ATT.discovery, { body: JSON.stringify({ snapshot: { base: d!.base, target: d!.target, generatedAt: d!.generatedAt, entity: guideEntity, explanation: e!.explanation, changedFieldCounts: e!.changedFieldCounts } }, null, 2), contentType: 'application/json' });
      const unexplained = e!.onlyInBase.length > 0 || e!.changed.length > 0 || e!.explainedByNewerSnapshot !== true;
      if (unexplained) {
        addFinding(info, {
          rootCauseKey: `data-version-diff-${slug(guideEntity).toLowerCase()}`, classification: 'MIGRATION_DIFFERENCE_PENDING',
          title: `${guideEntity}: data staging berbeda dari versi panduan (${e!.onlyInTarget.length} hanya di staging, ${e!.onlyInBase.length} hanya di versi panduan, ${e!.changed.length} isi berbeda)`,
          expected: 'Staging = versi panduan, kecuali data yang dibuat setelah export legacy',
          actual: text, references: [`MIG-VER-${slug(guideEntity)}`], source: 'runtime',
          notes: 'Versi panduan = ekstrak server lokal 2026-11-19 (jumlahnya sama dengan dokumen §2). Perbedaan bisa karena migrasi ulang dari snapshot legacy yang lebih baru atau data yang diubah di staging; perlu konfirmasi tim teknis.',
        });
      }
      declareStatus(info, 'PASSED', `Perbandingan per data selesai (PASSED = perbandingan dijalankan, BUKAN tidak ada beda). ${text}`);
    });
  }
});

test.describe('Migration reconciliation — record level', () => {
  for (const base of MIGRATION_BASELINE) {
    test(`MIG-REC-${slug(base.entity)} ${base.entity} record-level`, async ({}, info) => {
      tagTest(info, `MIG-REC-${slug(base.entity)}`, { module: `Migrasi / ${base.entity}`, layers: ['UI', 'API'] });
      const ds = diffSummary();
      const key = base.entity === 'Order' ? 'order' : base.entity === 'Lelang' ? 'lelang' : undefined;
      if (!key || !ds) {
        block(info, key ? 'run `npm run extract:v2`, `npm run extract:legacy` and `npm run compare:extracts` first' : 'no comparison source for this entity (needs DB or an approved UI/API source; no list found in V2 admin)');
      }
      let differences = 0;
      for (const sys of ['LAUT', 'DARAT']) {
        const d = ds![`${key}_${sys}`] as Record<string, number | boolean | Record<string, number>> | undefined;
        if (!d) block(info, `no comparison for ${key} ${sys}`);
        if (!d!.legacyComplete) block(info, `legacy ${sys} ${key} extract incomplete; comparison not reliable`);
        const keys = ['MATCHED', 'MISMATCHED', 'MISSING', 'DUPLICATE', 'UNEXPLAINED_DIFFERENCE', 'UNABLE_TO_VALIDATE', 'APPROVED_EXCLUSION'] as const;
        const classified = keys.reduce((a, k) => a + Number(d![k] ?? 0), 0);
        // Every legacy row and every V2-only row must be classified exactly once.
        expect(classified, `${key} ${sys}: all records classified`).toBe(Number(d!.legacyRows) + Number(d!.UNEXPLAINED_DIFFERENCE));
        const diff = Number(d!.MISMATCHED) + Number(d!.MISSING) + Number(d!.UNEXPLAINED_DIFFERENCE) + Number(d!.DUPLICATE);
        differences += diff;
        if (diff > 0) {
          const detail = `legacy ${d!.legacyRows}, V2 ${d!.v2Rows}: cocok ${d!.MATCHED}, kunci sama isi beda ${d!.MISMATCHED}, hanya di legacy ${d!.MISSING}, hanya di V2 ${d!.UNEXPLAINED_DIFFERENCE}, duplikat ${d!.DUPLICATE}`;
          addFinding(info, {
            rootCauseKey: `record-diff-${key}-${sys.toLowerCase()}`,
            classification: 'MIGRATION_DIFFERENCE_PENDING',
            title: `${base.entity} ${sys}: ${detail}`,
            actual: detail,
            expected: 'Setiap selisih dijelaskan atau disetujui (dicek manual oleh user)',
            references: [`MIG-REC-${slug(base.entity)}`],
            source: 'runtime',
            notes: 'Daftar per data: data/extracts/perbedaan-migrasi.xlsx (git-ignored). Bukan klasifikasi bug.' + (d!.mismatchByField ? ' Beda isi per kolom: ' + JSON.stringify(d!.mismatchByField) + '.' : '') + (d!.v2OnlyByIdPattern ? ' Hanya di V2 menurut pola ID: ' + JSON.stringify(d!.v2OnlyByIdPattern) + '.' : ''),
          });
        }
      }
      declareStatus(info, 'PASSED', `Perbandingan per record dijalankan (semua record terklasifikasi); ${differences} selisih dicatat untuk pengecekan manual. PASSED berarti perbandingan selesai, BUKAN tidak ada selisih.`);
    });
  }
});
