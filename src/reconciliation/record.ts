import { RECON_STATUSES, type KeyMapping, type RecordExclusion, type RecordReconItem, type RecordReconResult, type ReconStatus } from './types';

/**
 * Generic record-level reconciliation engine.
 *
 * IMPORTANT: no entity-specific mapping is shipped. A KeyMapping may only be
 * created after the legacy and V2 schemas, the key mapping and read access have
 * been verified. Unverified mappings are refused (result.blockedReason).
 * Currently exercised only with synthetic fixtures (tests/unit).
 */

function emptySummary(): Record<ReconStatus, number> {
  return Object.fromEntries(RECON_STATUSES.map((s) => [s, 0])) as Record<ReconStatus, number>;
}

export function defaultNormalize(v: unknown): unknown {
  if (v === undefined || v === null) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'number') return Number.isFinite(v) ? v : String(v);
  return v;
}

function equal(a: unknown, b: unknown): boolean {
  if (typeof a === 'object' || typeof b === 'object') return JSON.stringify(a) === JSON.stringify(b);
  return a === b;
}

function groupBy<T>(rows: T[], key: (r: T) => string | null | undefined): { groups: Map<string, T[]>; noKey: T[] } {
  const groups = new Map<string, T[]>();
  const noKey: T[] = [];
  for (const r of rows) {
    const k = key(r);
    if (k === null || k === undefined || String(k).trim() === '') {
      noKey.push(r);
      continue;
    }
    const ks = String(k);
    const arr = groups.get(ks);
    if (arr) arr.push(r);
    else groups.set(ks, [r]);
  }
  return { groups, noKey };
}

export function reconcileRecords<L, R>(
  legacyRows: L[],
  v2Rows: R[],
  mapping: KeyMapping<L, R>,
  exclusions: RecordExclusion[] = [],
): RecordReconResult {
  const summary = emptySummary();
  if (!mapping.verified || !mapping.verificationEvidence || mapping.verificationEvidence.trim() === '') {
    return {
      entity: mapping.entity,
      blockedReason: 'Key mapping is not verified (verified=false or no verificationEvidence). Record-level comparison refused.',
      items: [],
      summary,
    };
  }

  const items: RecordReconItem[] = [];
  const push = (i: RecordReconItem) => {
    items.push(i);
    summary[i.status]++;
  };
  const excl = new Map(exclusions.map((e) => [e.key, e]));

  const L = groupBy(legacyRows, mapping.legacyKey);
  const V = groupBy(v2Rows, mapping.v2Key);

  for (const _ of L.noKey) push({ key: null, status: 'UNABLE_TO_VALIDATE', side: 'legacy', note: 'legacy row without key' });
  for (const _ of V.noKey) push({ key: null, status: 'UNABLE_TO_VALIDATE', side: 'v2', note: 'V2 row without key' });

  const allKeys = new Set([...L.groups.keys(), ...V.groups.keys()]);
  for (const key of [...allKeys].sort()) {
    const l = L.groups.get(key) ?? [];
    const v = V.groups.get(key) ?? [];

    if (l.length > 1 || v.length > 1) {
      push({ key, status: 'DUPLICATE', side: l.length > 1 && v.length > 1 ? 'both' : l.length > 1 ? 'legacy' : 'v2', legacyCount: l.length, v2Count: v.length });
      continue;
    }

    if (l.length === 1 && v.length === 0) {
      const e = excl.get(key);
      if (e?.approved) push({ key, status: 'APPROVED_EXCLUSION', side: 'legacy', note: e.reason });
      else push({ key, status: 'MISSING', side: 'legacy', note: e ? `documented but not approved: ${e.reason}` : undefined });
      continue;
    }

    if (l.length === 0 && v.length === 1) {
      push({ key, status: 'UNEXPLAINED_DIFFERENCE', side: 'v2', note: 'present only in V2' });
      continue;
    }

    const diffs: Array<{ field: string; legacy: unknown; v2: unknown }> = [];
    for (const f of mapping.fields) {
      const norm = f.normalize ?? defaultNormalize;
      const a = norm(f.legacy(l[0]));
      const b = norm(f.v2(v[0]));
      if (!equal(a, b)) diffs.push({ field: f.name, legacy: a, v2: b });
    }
    push(diffs.length === 0 ? { key, status: 'MATCHED', side: 'both' } : { key, status: 'MISMATCHED', side: 'both', fieldDiffs: diffs });
  }

  return { entity: mapping.entity, items, summary };
}
