import fs from 'node:fs';
import { test } from '../../src/fixtures/test';
import { openV2Session } from '../../src/fixtures/v2-session';
import { apiGet } from '../../src/scenarios/rehearsal-impl';
// GET only: which V2 orders are eligible for invoice, and status of the QA orders from 25 Nov.
test('v2 eligible probe', async ({ browser }) => {
  const s = await openV2Session(browser, 'transporter');
  if ('error' in s) throw new Error(s.error);
  const el = await apiGet(s, '/api/vendor/finance/invoices/eligible-orders?mode=PER_ORDER&page=1&limit=100');
  const items = el.json?.data?.items ?? [];
  const out: any = { eligibleCount: items.length, sample: items.slice(0, 3), statuses: {} };
  for (const x of items) out.statuses[x.status ?? x.orderStatus ?? '?'] = (out.statuses[x.status ?? x.orderStatus ?? '?'] ?? 0) + 1;
  out.qa = items.filter((x: any) => /^ORD\d{10}$/.test(x.orderCode));
  const ord = await apiGet(s, '/api/vendor/order?page=1&limit=20&search=ORD558');
  out.vendorOrderSearch = { status: ord.status, data: JSON.stringify(ord.json).slice(0, 3000) };
  fs.writeFileSync('/tmp/qa-probe/v2-eligible.json', JSON.stringify(out, null, 1));
  await s.close();
});
