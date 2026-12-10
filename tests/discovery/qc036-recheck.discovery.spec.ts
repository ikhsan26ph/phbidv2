import fs from 'node:fs';
import { test } from '../../src/fixtures/test';
import { openV2Session } from '../../src/fixtures/v2-session';
// QC-036 recheck: open V2 "Buat Invoice" per order, read Informasi Harga; NEVER save (GET only).
const ORDERS: Record<string, string> = { ORDL00001470: '96d77c8f-98a8-50ab-bfdf-f5551d3b5216', ORDD00002673: 'f3383fbc-b95c-539e-b85f-b0a56e5f8b6f' };
test('qc036 recheck per order', async ({ browser }) => {
  test.setTimeout(300_000);
  const s = await openV2Session(browser, 'transporter');
  if ('error' in s) throw new Error(s.error);
  const out: Record<string, unknown> = {};
  const api: Array<{ path: string; body: string }> = [];
  s.page.on('response', async (r) => { const u = new URL(r.url()); if (/invoice|finance|order/.test(u.pathname) && r.request().method() === 'GET') api.push({ path: u.pathname + u.search, body: (await r.text().catch(() => '')).slice(0, 3000) }); });
  for (const [code, id] of Object.entries(ORDERS)) {
    api.length = 0;
    await s.page.goto(`/vendor-portal/order/${id}/proses-invoice/buat-invoice`);
    await s.page.waitForTimeout(6000);
    const t = (await s.page.locator('body').innerText()).replace(/\s+/g, ' ');
    const i = t.indexOf('Informasi Harga');
    out[code] = { url: s.page.url(), block: i >= 0 ? t.slice(i, i + 900) : t.slice(0, 900), api: [...api] };
    await s.page.screenshot({ path: `/tmp/qa-probe/qc036-${code}.png`, fullPage: true });
  }
  out.writes = s.writes.map((w) => `${w.method} ${w.path}`);
  fs.writeFileSync('/tmp/qa-probe/qc036-recheck.json', JSON.stringify(out, null, 1));
  await s.close();
});
