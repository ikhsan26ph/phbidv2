import { test, expect } from '@playwright/test';
import { reconcileAggregate } from '../../src/reconciliation/aggregate';
import { reconcileRecords } from '../../src/reconciliation/record';
import { MIGRATION_BASELINE } from '../../src/reconciliation/baseline';
import type { KeyMapping } from '../../src/reconciliation/types';

test.describe('Aggregate reconciliation (synthetic)', () => {
  const base = { entity: 'X', evidenceLevel: 'MEASURED' as const, sourceRef: 'synthetic' };

  test('MATCHED', () => {
    expect(reconcileAggregate({ ...base, legacy: 10, v2: 10 }).status).toBe('MATCHED');
  });

  test('UNABLE_TO_VALIDATE when a side is missing', () => {
    expect(reconcileAggregate({ ...base, legacy: null, v2: 10 }).status).toBe('UNABLE_TO_VALIDATE');
    expect(reconcileAggregate({ ...base, legacy: 10, v2: null }).status).toBe('UNABLE_TO_VALIDATE');
  });

  test('UNABLE_TO_VALIDATE when breakdown is inconsistent', () => {
    const r = reconcileAggregate({ ...base, legacy: 10, legacyBreakdown: [{ source: 'a', count: 3 }, { source: 'b', count: 6 }], v2: 10 });
    expect(r.status).toBe('UNABLE_TO_VALIDATE');
  });

  test('APPROVED_EXCLUSION only when approved exclusions cover the whole difference', () => {
    const ok = reconcileAggregate({ ...base, legacy: 10, v2: 8, exclusions: [{ count: 2, reason: 'r', approved: true, detailedPerRecord: true }] });
    expect(ok.status).toBe('APPROVED_EXCLUSION');
    const partial = reconcileAggregate({ ...base, legacy: 10, v2: 7, exclusions: [{ count: 2, reason: 'r', approved: true, detailedPerRecord: true }] });
    expect(partial).toMatchObject({ status: 'UNEXPLAINED_DIFFERENCE', unexplained: 1 });
  });

  test('documented-but-unapproved reason does NOT make a difference acceptable', () => {
    const r = reconcileAggregate({ ...base, legacy: 10, v2: 9, exclusions: [{ count: 1, reason: 'no org', approved: false, detailedPerRecord: false }] });
    expect(r.status).toBe('UNEXPLAINED_DIFFERENCE');
    expect(r.documentedUnapproved).toBe(1);
    expect(r.notes.join(' ')).toMatch(/NOT yet approved/);
  });

  test('V2 larger than legacy -> UNEXPLAINED_DIFFERENCE (duplicates only provable at record level)', () => {
    expect(reconcileAggregate({ ...base, legacy: 5, v2: 6 }).status).toBe('UNEXPLAINED_DIFFERENCE');
  });

  test('document baseline evaluates as expected (document figures only)', () => {
    const byEntity = Object.fromEntries(MIGRATION_BASELINE.map((b) => [b.entity, reconcileAggregate(b)]));
    expect(byEntity['Order']).toMatchObject({ difference: 1, status: 'UNEXPLAINED_DIFFERENCE', evidenceLevel: 'DOCUMENT_ONLY' });
    expect(byEntity['Invoice'].status).toBe('MATCHED');
    expect(byEntity['Biaya tambahan'].status).toBe('MATCHED');
    expect(byEntity['Lelang']).toMatchObject({ difference: 49, status: 'UNEXPLAINED_DIFFERENCE' });
    expect(byEntity['Penawaran']).toMatchObject({ difference: 565, status: 'UNEXPLAINED_DIFFERENCE' });
    for (const r of Object.values(byEntity)) expect(r.notes.join(' ')).toMatch(/not verified/);
  });
});

test.describe('Record-level reconciliation (synthetic fixtures)', () => {
  type Legacy = { src: string; id: number | null; amount: number; name: string };
  type V2 = { legacyRef: string | null; total: number; name: string };

  const mapping: KeyMapping<Legacy, V2> = {
    entity: 'SyntheticInvoice',
    verified: true,
    verificationEvidence: 'synthetic fixture for unit test',
    legacyKey: (r) => (r.id === null ? null : `${r.src}:${r.id}`),
    v2Key: (r) => r.legacyRef,
    fields: [
      { name: 'amount', legacy: (r) => r.amount, v2: (r) => r.total },
      { name: 'name', legacy: (r) => r.name, v2: (r) => r.name },
    ],
  };

  const legacy: Legacy[] = [
    { src: 'darat', id: 1, amount: 100, name: 'A' }, // matched
    { src: 'darat', id: 2, amount: 200, name: 'B' }, // mismatched amount
    { src: 'darat', id: 3, amount: 300, name: 'C' }, // missing
    { src: 'laut', id: 4, amount: 400, name: 'D' }, // approved exclusion
    { src: 'laut', id: 5, amount: 500, name: 'E' }, // documented but unapproved -> missing
    { src: 'laut', id: 6, amount: 600, name: 'F' }, // duplicate in V2
    { src: 'laut', id: null, amount: 0, name: 'no key' }, // unable to validate
  ];
  const v2: V2[] = [
    { legacyRef: 'darat:1', total: 100, name: ' A ' },
    { legacyRef: 'darat:2', total: 250, name: 'B' },
    { legacyRef: 'laut:6', total: 600, name: 'F' },
    { legacyRef: 'laut:6', total: 600, name: 'F' },
    { legacyRef: 'laut:99', total: 1, name: 'extra' }, // only in V2
  ];

  test('classifies every status', () => {
    const r = reconcileRecords(legacy, v2, mapping, [
      { key: 'laut:4', reason: 'approved by BA (synthetic)', approved: true },
      { key: 'laut:5', reason: 'documented only', approved: false },
    ]);
    expect(r.blockedReason).toBeUndefined();
    expect(r.summary).toEqual({
      MATCHED: 1,
      MISMATCHED: 1,
      MISSING: 2,
      APPROVED_EXCLUSION: 1,
      DUPLICATE: 1,
      UNEXPLAINED_DIFFERENCE: 1,
      UNABLE_TO_VALIDATE: 1,
    });
    expect(r.items.find((i) => i.key === 'darat:2')?.fieldDiffs).toEqual([{ field: 'amount', legacy: 200, v2: 250 }]);
    expect(r.items.find((i) => i.key === 'laut:5')?.note).toMatch(/not approved/);
    expect(r.items.find((i) => i.key === 'laut:6')).toMatchObject({ status: 'DUPLICATE', side: 'v2', v2Count: 2 });
  });

  test('refuses to compare when mapping is not verified', () => {
    const r = reconcileRecords(legacy, v2, { ...mapping, verified: false });
    expect(r.blockedReason).toMatch(/not verified/);
    expect(r.items).toEqual([]);
    const r2 = reconcileRecords(legacy, v2, { ...mapping, verificationEvidence: '' });
    expect(r2.blockedReason).toBeDefined();
  });
});
