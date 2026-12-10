import fs from 'node:fs';
import { test } from '../../src/fixtures/test';
import { openV2Session } from '../../src/fixtures/v2-session';
import { apiGet } from '../../src/scenarios/rehearsal-impl';
// RH-22 (GET only): which migrated invoices carry PPh? Raw shape of monitoring-invoice + eligible-orders (alreadyInvoiced, pph).
const OUT = '/tmp/qa-probe/rh22.json';
const rd = () => (fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {});
const wr = (k: string, v: unknown) => fs.writeFileSync(OUT, JSON.stringify({ ...rd(), [k]: v }, null, 1));

test('admin monitoring-invoice raw', async ({ browser }) => {
  test.setTimeout(600_000);
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) throw new Error(s.error);
  const rows: any[] = []; let meta: any = null;
  for (let p = 1; p <= 10; p++) {
    const r = await apiGet(s, `/api/monitoring-invoice?page=${p}&limit=100`);
    const items = r.json?.data?.items ?? r.json?.data ?? [];
    meta = r.json?.data?.meta ?? r.json?.meta ?? meta;
    rows.push(...items);
    if (items.length < 100) break;
  }
  const one = rows[0];
  const probes: Record<string, unknown> = {};
  for (const u of [`/api/monitoring-invoice/${one?.id}`, `/api/invoices/${one?.id}`, `/api/monitoring-invoice/${one?.id}/detail`]) {
    const r = await apiGet(s, u); probes[u] = { status: r.status, body: JSON.stringify(r.json).slice(0, 1500) };
  }
  wr('admin', { count: rows.length, meta, keys: [...new Set(rows.flatMap((x) => Object.keys(x)))], sample: rows.slice(0, 2), probes });
  fs.writeFileSync('/tmp/qa-probe/rh22-admin-invoices.json', JSON.stringify(rows));
  await s.close();
});

test('transporter eligible-orders pph', async ({ browser }) => {
  test.setTimeout(600_000);
  const s = await openV2Session(browser, 'transporter');
  if ('error' in s) throw new Error(s.error);
  const all: any[] = [];
  for (const mode of ['PER_ORDER']) for (let p = 1; p <= 30; p++) {
    const r = await apiGet(s, `/api/vendor/finance/invoices/eligible-orders?mode=${mode}&page=${p}&limit=100`);
    const items = r.json?.data?.items ?? [];
    all.push(...items);
    if (items.length < 100) break;
  }
  const inv = all.filter((x) => x.alreadyInvoiced);
  const inv2 = await apiGet(s, '/api/vendor/finance/monitoring-invoice?page=1&limit=100');
  wr('transporter', { eligibleTotal: all.length, invoiced: inv.length, invoicedWithPph: inv.filter((x) => Number(x.pph) > 0).length, keys: [...new Set(all.flatMap((x) => Object.keys(x)))], vendorMonInvoice: { status: inv2.status, body: JSON.stringify(inv2.json).slice(0, 2500) } });
  fs.writeFileSync('/tmp/qa-probe/rh22-eligible.json', JSON.stringify(all));
  await s.close();
});
