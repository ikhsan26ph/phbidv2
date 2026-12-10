import { test, expect } from '@playwright/test';
import { lelangMapping, orderMapping } from '../../src/reconciliation/legacy-v2-mappings';
import { reconcileRecords } from '../../src/reconciliation/record';

// Synthetic rows only (shapes follow the observed legacy/V2 field names; values are invented).
test('order mapping LAUT: key, field and price normalisation', () => {
  const m = orderMapping('LAUT');
  const legacy = [
    { ID: 1, ID_Order: 'A-1', Nomor_Lelang: 'L-1', Harga: 'Rp. 18.000.000' },
    { ID: 2, ID_Order: 'A-2', Nomor_Lelang: 'L-2', Harga: 'Rp. 1.000.000' },
    { ID: 3, ID_Order: 'A-3', Nomor_Lelang: 'L-3', Harga: 'Rp. 5.000.000' },
  ];
  const v2 = [
    { legacySource: 'LAUT', legacyId: '1', legacyNo: 'A-1', legacyNoLelang: 'L-1', totalHarga: '18000000' },
    { legacySource: 'LAUT', legacyId: '2', legacyNo: 'A-2', legacyNoLelang: 'L-2', totalHarga: '990000' },
    { legacySource: 'LAUT', legacyId: 'td:9', legacyNo: 'X', totalHarga: '1' },
  ];
  const r = reconcileRecords(legacy, v2, m);
  expect(r.summary).toMatchObject({ MATCHED: 1, MISMATCHED: 1, MISSING: 1, UNEXPLAINED_DIFFERENCE: 1 });
  expect(r.items.find((i) => i.key === 'LAUT:2')?.fieldDiffs).toEqual([{ field: 'harga (angka)', legacy: 1000000, v2: 990000 }]);
});

test('order mapping DARAT uses decryptedID and nomor_order', () => {
  const m = orderMapping('DARAT');
  const r = reconcileRecords(
    [{ ID: 'abcdef', decryptedID: 7, nomor_order: 'O-7', nomor_lelang: 'N-7', harga: '3.100.000' }],
    [{ legacySource: 'DARAT', legacyId: '7', legacyNo: 'O-7', legacyNoLelang: null, totalHarga: '3100000' }],
    m,
  );
  expect(r.items[0].status).toBe('MISMATCHED');
  expect(r.items[0].fieldDiffs?.map((d) => d.field)).toEqual(['nomor lelang']);
});

test('lelang mapping: prefixed V2 ids are not legacy ids', () => {
  const m = lelangMapping('DARAT');
  const r = reconcileRecords(
    [{ ID: 10, nomor_lelang: 'N-10' }, { ID: 11, nomor_lelang: 'N-11' }],
    [{ legacySource: 'DARAT', legacyId: '10', legacyNo: 'N-10' }, { legacySource: 'DARAT', legacyId: 'tmp:5', legacyNo: 'N-5' }],
    m,
  );
  expect(r.summary).toMatchObject({ MATCHED: 1, MISSING: 1, UNEXPLAINED_DIFFERENCE: 1 });
});
