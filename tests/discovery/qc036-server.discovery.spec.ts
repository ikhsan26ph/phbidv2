import fs from 'node:fs';
import { test } from '../../src/fixtures/test';
import { openV2Session } from '../../src/fixtures/v2-session';
// QC-036 recheck: capture the save payload of "Buat Invoice" per order; the POST is ABORTED in the browser (never reaches the server).
test('qc036 server validation', async ({ browser }) => {
  test.setTimeout(300_000);
  const s = await openV2Session(browser, 'transporter', { writes: true });
  if ('error' in s) throw new Error(s.error);
  const page = s.page;
  let body: string | null = null; let ct = ''; let target = ''; let status = 0; let resp = ''; let profile: unknown = {};
  await page.route((u) => /\/api\//.test(u.pathname), async (route) => {
    const r = route.request();
    if (['GET', 'HEAD', 'OPTIONS'].includes(r.method()) || /\/auth\//.test(new URL(r.url()).pathname)) return route.fallback();
    const path = new URL(r.url()).pathname;
    if (/invoice-profile$/.test(path)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(profile) }); // mocked, never sent
    if (/client-error$/.test(path)) return route.abort();
    if (!/\/vendor\/finance\/order\/[^/]+\/invoices$/.test(path) || !/staging/.test(new URL(r.url()).hostname)) return route.abort();
    const b = JSON.parse(r.postData() || '{}'); b.totalHarga = 4276530; // tampered: DPP + PPN (PPh not subtracted)
    body = JSON.stringify(b); ct = r.headers()['content-type'] ?? ''; target = `${r.method()} ${path}`;
    return route.continue({ postData: body });
  });
  page.on('response', async (x) => { if (x.request().method() === 'GET' && /invoice-profile$/.test(new URL(x.url()).pathname)) profile = await x.json().catch(() => ({}));
     if (x.request().method() === 'POST' && /\/invoices$/.test(new URL(x.url()).pathname)) { status = x.status(); resp = (await x.text().catch(() => '')).replace(/"stack":"[^"]*"/g, '"stack":"<cut>"').slice(0, 800); } });
  await page.goto('/vendor-portal/order/96d77c8f-98a8-50ab-bfdf-f5551d3b5216/proses-invoice/buat-invoice'); await page.waitForTimeout(6000);
  await page.getByRole('button', { name: 'Lanjutkan', exact: true }).last().click(); await page.waitForTimeout(3000);
  const nomor = page.locator("input[placeholder='INV/2026/05/001']");
  if (await nomor.count()) await nomor.fill(`QA-TEST-${new Date().toISOString().slice(0,16).replace(/\D/g,'')}-QC036`);
  const d = page.locator("input[placeholder='DD/MM/YYYY']");
  if ((await d.count()) > 1) { await d.nth(1).click(); await page.waitForTimeout(800); await page.locator('text="30" >> visible=true').last().click(); }
  const val = (sel: string) => page.locator(sel).first().inputValue().catch(() => '');
  if (!(await val("input[placeholder='Masukkan Nomor Rekening']"))) await page.locator("input[placeholder='Masukkan Nomor Rekening']").fill('1234567890');
  if (await page.getByRole('button', { name: 'Pilih Nama Bank', exact: true }).count()) { await page.getByRole('button', { name: 'Pilih Nama Bank', exact: true }).click(); await page.waitForTimeout(600); await page.locator('text="BCA" >> visible=true').first().click().catch(() => undefined); }
  if (!(await val("input[placeholder='Masukkan Atas Nama']"))) await page.locator("input[placeholder='Masukkan Atas Nama']").fill('QA-TEST rekening uji');
  const screen = await page.evaluate(() => { const t = document.body.innerText; const i = t.indexOf('Harga DPP'); return t.slice(i, i + 250).replace(/\s+/g, ' '); });
  await page.getByRole('button', { name: 'Lanjutkan', exact: true }).last().click().catch(() => undefined); await page.waitForTimeout(1500);
  await page.screenshot({ path: '/tmp/qa-probe/qc036-server.png', fullPage: true });
  await page.getByRole('button', { name: 'Simpan', exact: true }).last().click().catch(() => undefined); await page.waitForTimeout(8000);
  const tot = body ? (body.match(/"?(totalDPP|totalHarga|ppn|pph|diskon)"?[^,\r\n]{0,60}/g) ?? []) : [];
  fs.writeFileSync('/tmp/qa-probe/qc036-server.json', JSON.stringify({ status, resp, screen, target, ct, tot, body: (body ?? '').slice(0, 2500), writes: s.writes.map((w) => `${w.method} ${w.path}`) }, null, 1));
  await s.close();
});
