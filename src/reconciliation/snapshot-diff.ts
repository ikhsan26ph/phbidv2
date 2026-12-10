import fs from 'node:fs';
import path from 'node:path';

/**
 * Reads data/extracts/snapshot-diff.json (npm run compare:snapshots): record-level comparison of the "versi panduan"
 * V2 snapshot (LAN extract 2026-11-19, counts = guide §2) with the current target (staging). Local file only.
 */
export interface SnapshotRecord { id: string; label: string; created: string | null; afterExport: boolean; filled: string[]; empty: string[]; status: unknown }
export interface SnapshotChange { id: string; label: string; fields: Array<{ field: string; base: string; target: string; kind: string }> }
export interface SnapshotEntity {
  base: number; target: number; difference: number;
  onlyInTarget: SnapshotRecord[]; onlyInBase: SnapshotRecord[]; changed: SnapshotChange[];
  changedFieldCounts: Record<string, number>; explainedByNewerSnapshot: boolean | null; explanation: string;
  distinctPenugasan?: { base: number; target: number; onlyInTarget: number; onlyInBase: number };
}
export interface SnapshotDiff { generatedAt: string; base: string; target: string; exportCutoff: string; entities: Record<string, SnapshotEntity | { skipped: string }> }

export const SNAPSHOT_XLSX = 'data/extracts/perbedaan-versi-data.xlsx';
/** guide entity name -> snapshot entity name */
export const SNAPSHOT_ENTITY: Record<string, string> = { Order: 'Order', Lelang: 'Lelang', Invoice: 'Invoice', Penugasan: 'Penugasan (baris tracking)' };

export function loadSnapshotDiff(file = path.resolve(__dirname, '..', '..', 'data', 'extracts', 'snapshot-diff.json')): SnapshotDiff | undefined {
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as SnapshotDiff) : undefined;
}

export function snapshotEntity(d: SnapshotDiff | undefined, guideEntity: string): SnapshotEntity | undefined {
  const e = d?.entities[SNAPSHOT_ENTITY[guideEntity] ?? guideEntity];
  return e && !('skipped' in e) ? e : undefined;
}

const short = (d: string | null) => (d ? d.slice(0, 10) : '?');
const list = <T,>(a: T[], f: (x: T) => string, max: number) => (a.length ? a.slice(0, max).map(f).join('; ') + (a.length > max ? `; … +${a.length - max} lainnya` : '') : '-');

/** Human-readable listing (Indonesian) of which records differ; long lists are cut, full list in SNAPSHOT_XLSX. */
export function describeSnapshot(e: SnapshotEntity, max = 15): string {
  const parts = [
    `Versi panduan ${e.base}, staging ${e.target} (selisih ${e.difference >= 0 ? '+' : ''}${e.difference}).`,
    `Hanya di staging (${e.onlyInTarget.length}): ${list(e.onlyInTarget, (x) => `${x.label} dibuat ${short(x.created)}${x.empty.length ? `, kosong: ${x.empty.join(', ')}` : ''}`, max)}.`,
    `Hanya di versi panduan (${e.onlyInBase.length}): ${list(e.onlyInBase, (x) => `${x.label} dibuat ${short(x.created)}`, max)}.`,
    `Isi berbeda (${e.changed.length}): ${list(e.changed, (c) => `${c.label} — ${c.fields.map((f) => `${f.field}: ${f.base} → ${f.target}${f.kind !== 'nilai berubah' ? ` (${f.kind})` : ''}`).join(', ')}`, max)}.`,
  ];
  if (e.distinctPenugasan) parts.push(`Penugasan unik: versi panduan ${e.distinctPenugasan.base}, staging ${e.distinctPenugasan.target} (${e.distinctPenugasan.onlyInTarget} baru, ${e.distinctPenugasan.onlyInBase} hilang).`);
  parts.push(`Daftar lengkap: ${SNAPSHOT_XLSX}.`);
  return parts.join(' ');
}
