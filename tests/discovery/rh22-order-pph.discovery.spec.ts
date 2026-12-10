import fs from 'node:fs';
import { test } from '../../src/fixtures/test';
import { openV2Session } from '../../src/fixtures/v2-session';
import { apiGet } from '../../src/scenarios/rehearsal-impl';
// RH-22 (GET only): admin GET /api/order/:id for every order that has a migrated invoice -> ppn/pph fields.
test('admin order detail pph', async ({ browser }) => {
  test.setTimeout(1_200_000);
  const inv: any[] = JSON.parse(fs.readFileSync('/tmp/qa-probe/rh22-admin-invoices.json', 'utf8'));
  const ids = [...new Set(inv.map((i) => i.orderId))];
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) throw new Error(s.error);
  const out: Record<string, unknown> = {};
  const first = await apiGet(s, `/api/order/${ids[0]}`);
  fs.writeFileSync('/tmp/qa-probe/rh22-order-sample.json', JSON.stringify(first, null, 1));
  for (const id of ids) { const r = await apiGet(s, `/api/order/${id}`); out[id] = { status: r.status, data: r.json?.data ?? r.json }; }
  fs.writeFileSync('/tmp/qa-probe/rh22-orders.json', JSON.stringify(out));
  await s.close();
});
