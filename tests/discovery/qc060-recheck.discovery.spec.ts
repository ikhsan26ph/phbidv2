import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { newLegacyContext } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, tagTest } from '../../src/fixtures/status';
import { getRoleCredentials } from '../../src/config/env';

/**
 * QC-060 recheck (7 Dec, READ-ONLY): order-level biaya tambahan (no Invoice Biaya Tambahan) must show in V2.
 * Legacy Laut: GET orderdetail + uploadinvoice HTML. V2 staging admin: order detail page (text + API JSON GETs),
 * /monitoring-invoice filtered by ID Order (orders + the two ADDCOST comparison invoices' orders).
 * Output: data/extracts/qc060-recheck.json + qc060-*.png
 */
const DIR = path.resolve(__dirname, '../../data/extracts');
const OUT = path.join(DIR, 'qc060-recheck.json');
const ORDERS = [
  { legacyNo: '20231006-06502', legacyId: 224, id2: 'YWNQQzZKaUwvNGR6WTNmK2tkcUNKUT09', v2Code: 'ORDL00000224', v2Id: '5166662d-416f-5c3a-b7e1-ac11336ee8b4', biaya: 340000 },
  { legacyNo: '20260928-27702', legacyId: 1467, id2: 'OGNpRlI2d09jVWU2eEFneGNmNmZSQT09', v2Code: 'ORDL00001467', v2Id: 'f5943fc8-a8f2-5a91-8adc-72edb07609f9', biaya: 450000 },
];
const COMPARE_INVOICES = ['IKINVCTMBHN20250317B', '001/V/24/B/BO/ADDCOST'];
const res: Record<string, any> = { at: new Date().toISOString(), legacy: {}, v2: {} };
const save = () => fs.writeFileSync(OUT, JSON.stringify(res, null, 1));

test.describe.configure({ mode: 'serial' });

test('QC-060 legacy Laut', async ({ browser }, info) => {
  tagTest(info, 'DISC-QC060-LEGACY', { module: 'Order', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(10 * 60_000);
  const creds = getRoleCredentials('platform_admin');
  if (!creds) block(info, 'no admin credentials');
  const { context, baseUrl } = await newLegacyContext(browser, 'laut');
  try {
    const page = await context.newPage();
    const li = await legacyLogin(page, 'laut', baseUrl, creds!);
    if (!li.ok) block(info, 'legacy laut login failed');
    for (const o of ORDERS) {
      const r = await page.evaluate(async ({ id2, id }) => {
        const grab = async (u: string) => {
          const r = await fetch(u, { credentials: 'same-origin' });
          const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
          doc.querySelectorAll('script,style,nav,aside').forEach((e) => e.remove());
          const text = (doc.body?.textContent ?? '').replace(/\s+/g, ' ').trim();
          const lines = [...doc.querySelectorAll('tr, li, p, div, span, label, h4, h5')]
            .filter((e) => e.children.length < 6)
            .map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim())
            .filter((t) => t.length < 200 && /biaya|total|harga|Rp|dokumen/i.test(t));
          return { status: r.status, url: u, lines: [...new Set(lines)].slice(0, 80), text: text.slice(0, 5000) };
        };
        return { detail: await grab('/order/orderdetail/' + id2), uploadinvoice: await grab('/order/uploadinvoice/' + id) };
      }, { id2: o.id2, id: o.legacyId });
      res.legacy[o.legacyNo] = r;
      await page.goto(`${baseUrl}/order/orderdetail/${o.id2}`, { waitUntil: 'domcontentloaded' }).catch(() => undefined);
      await page.waitForTimeout(2500);
      await page.screenshot({ path: path.join(DIR, `qc060-legacy-${o.legacyId}.png`), fullPage: true }).catch(() => undefined);
      save();
    }
  } finally {
    save();
    await context.close();
  }
});

async function filterInvoice(v: V2Session, placeholder: string, value: string) {
  const page = v.page;
  await page.goto('/monitoring-invoice', { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
  await settle(page, 2000);
  await page.getByRole('button', { name: /^Filter\b/ }).first().click({ timeout: 15_000 }).catch(() => undefined);
  const box = page.getByPlaceholder(placeholder, { exact: true }).first();
  if (!(await box.isVisible().catch(() => false))) await page.getByRole('button', { name: /^Filter\b/ }).first().click().catch(() => undefined);
  await box.fill(value).catch(() => undefined);
  await page.waitForTimeout(600);
  const respP = page.waitForResponse((r) => r.request().method() === 'GET' && /\/api\/monitoring-invoice\?/.test(r.url()), { timeout: 30_000 }).catch(() => null);
  await box.press('Enter').catch(() => undefined);
  let resp = await respP;
  if (!resp) {
    const p2 = page.waitForResponse((r) => r.request().method() === 'GET' && /\/api\/monitoring-invoice\?/.test(r.url()), { timeout: 20_000 }).catch(() => null);
    await page.getByRole('button', { name: 'Terapkan' }).first().click({ timeout: 10_000 }).catch(() => undefined);
    resp = await p2;
  }
  let json: any = null;
  if (resp) { try { json = await resp.json(); } catch { /* */ } }
  await settle(page, 1500);
  const rows = (await page.locator('tbody tr').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim());
  const data: any[] = json?.data ?? json?.data?.data ?? [];
  return { query: resp ? decodeURIComponent(resp.url().split('?')[1] ?? '') : null, status: resp?.status() ?? null, total: json?.meta?.total ?? json?.total ?? (Array.isArray(data) ? data.length : null), apiRows: Array.isArray(data) ? data : json, rows };
}

test('QC-060 V2 staging', async ({ browser }, info) => {
  tagTest(info, 'DISC-QC060-V2', { module: 'Order', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.setTimeout(15 * 60_000);
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const v = s as V2Session; const page = v.page;
  const apiLog: Array<{ url: string; status: number; json: unknown }> = [];
  page.on('response', async (r) => {
    if (r.request().method() !== 'GET' || !/\/api\//.test(r.url())) return;
    const ct = r.headers()['content-type'] ?? '';
    if (!ct.includes('json')) return;
    const j = await r.json().catch(() => null);
    apiLog.push({ url: r.url(), status: r.status(), json: j });
  });
  try {
    for (const o of ORDERS) {
      const i0 = apiLog.length;
      await page.goto(`/order/${o.v2Id}`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
      await settle(page, 4000);
      // expand tabs/accordions that mention biaya / rincian / harga (read-only UI toggles)
      for (const t of await page.locator('button, [role=tab]').filter({ hasText: /biaya|rincian|harga|pembayaran/i }).all()) await t.click({ timeout: 2000 }).catch(() => undefined);
      await page.waitForTimeout(1500);
      const text = await page.evaluate(() => (document.querySelector('main') as HTMLElement | null ?? document.body).innerText);
      const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
      const rel = lines.filter((l, i) => /biaya|total|harga|Rp/i.test(l) || /biaya|total|harga/i.test(lines[i - 1] ?? ''));
      await page.screenshot({ path: path.join(DIR, `qc060-v2-${o.v2Code}.png`), fullPage: true });
      const calls = apiLog.slice(i0).filter((c) => c.url.includes(o.v2Id) || /order/i.test(c.url));
      const blob = JSON.stringify(calls.map((c) => c.json));
      const keyHits = [...new Set((blob.match(/"[A-Za-z_]*(biaya|Biaya|additional|Additional|extra|Extra|tambahan|Tambahan|totalHarga|total)[A-Za-z_]*"\s*:\s*("[^"]*"|[-\d.]+|null|\[[^\]]{0,200}\]|true|false)/g) ?? []))].slice(0, 60);
      res.v2[o.v2Code] = {
        expectTotal: null,
        has340or450InPage: lines.filter((l) => l.includes(o.biaya.toLocaleString('id-ID'))),
        biayaLines: lines.filter((l) => /biaya tambahan/i.test(l)),
        relevantLines: rel.slice(0, 80),
        apiCalls: calls.map((c) => ({ url: c.url.replace(/^https?:\/\/[^/]+/, ''), status: c.status })),
        apiKeyHits: keyHits,
        apiContainsBiayaValue: blob.includes(String(o.biaya)),
      };
      res.v2[o.v2Code].apiDetail = calls.find((c) => c.url.includes(o.v2Id))?.json ?? null;
      res.v2[o.v2Code].invoiceByOrder = await filterInvoice(v, 'Masukkan ID Order', o.v2Code);
      await page.screenshot({ path: path.join(DIR, `qc060-v2-invoice-${o.v2Code}.png`), fullPage: true });
      save();
    }
    res.v2.compareInvoices = {};
    for (const no of COMPARE_INVOICES) {
      res.v2.compareInvoices[no] = await filterInvoice(v, 'Masukkan No. Invoice', no);
      save();
    }
    res.v2.writes = v.writes;
  } finally {
    save();
    await v.close();
  }
});
