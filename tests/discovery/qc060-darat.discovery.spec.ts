import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { newLegacyContext } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, tagTest } from '../../src/fixtures/status';
import { getConfig, getRoleCredentials } from '../../src/config/env';

/**
 * QC-060 Darat (7 Dec, READ-ONLY): the 35 legacy Darat orders with order-level biaya tambahan
 * (targets from data/extracts/qc060-darat-targets.json). Legacy: GET /orderlist/orderdetail/<ID2> HTML.
 * V2 staging admin: GET /api/order/{id}, GET /api/monitoring-invoice?scope=PER_ORDER&noOrder=, order detail page
 * "Vendor dan Harga" text (no clicks). Output: data/extracts/qc060-darat.json
 */
const DIR = path.resolve(__dirname, '../../data/extracts');
const T: any[] = JSON.parse(fs.readFileSync(path.join(DIR, 'qc060-darat-targets.json'), 'utf8'));
const OUT = path.join(DIR, 'qc060-darat.json');
const res: Record<string, any> = { at: new Date().toISOString(), legacy: {}, v2: {} };
const save = () => fs.writeFileSync(OUT, JSON.stringify(res, null, 1));
test.describe.configure({ mode: 'serial' });

test('QC-060 Darat legacy', async ({ browser }, info) => {
  tagTest(info, 'DISC-QC060-DARAT-LEGACY', { module: 'Order', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(20 * 60_000);
  const creds = getRoleCredentials('platform_admin');
  if (!creds) block(info, 'no admin credentials');
  const { context, baseUrl } = await newLegacyContext(browser, 'darat');
  try {
    const page = await context.newPage();
    const li = await legacyLogin(page, 'darat', baseUrl, creds!);
    if (!li.ok) block(info, 'legacy darat login failed');
    for (const o of T) {
      res.legacy[o.no] = await page.evaluate(async (id2) => {
        const r = await fetch('/orderlist/orderdetail/' + id2, { credentials: 'same-origin' });
        const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
        doc.querySelectorAll('script,style,nav,aside,header').forEach((e) => e.remove());
        const lines = [...doc.querySelectorAll('tr, li, p, div, span, label, h4, h5, td')]
          .filter((e) => e.children.length < 4)
          .map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim())
          .filter((t) => t.length < 160 && /biaya tambahan|total|harga|ppn|pph/i.test(t));
        return { status: r.status, lines: [...new Set(lines)].slice(0, 40) };
      }, o.id2);
      save();
    }
  } finally { save(); await context.close(); }
});

test('QC-060 Darat V2', async ({ browser }, info) => {
  tagTest(info, 'DISC-QC060-DARAT-V2', { module: 'Order', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.setTimeout(40 * 60_000);
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const v = s as V2Session; const page = v.page;
  const api = getConfig().apiBaseUrl.replace(/\/$/, '');
  const get = (p: string) => page.evaluate(async ({ u, auth }) => {
    const r = await fetch(u, { headers: auth ? { Authorization: auth } : {} });
    return { st: r.status, j: await r.json().catch(() => null) };
  }, { u: `${api}/${p}`, auth: v.authHeader() });
  try {
    await page.goto('/order', { waitUntil: 'domcontentloaded' }); await settle(page, 3000);
    for (const o of T) {
      const d = await get(`order/${o.v2Id}`);
      const x = d.j?.data ?? {};
      const inv = await get(`monitoring-invoice?page=1&limit=20&scope=PER_ORDER&noOrder=${o.v2Code}`);
      const invRows = (inv.j?.data ?? []).map((r: any) => ({ no: r.nomorInvoice ?? r.noInvoice, total: r.totalTagihan ?? r.total ?? r.grandTotal, jenis: r.jenisInvoice ?? r.tipe ?? r.type }));
      await page.goto(`/order/${o.v2Id}`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
      await settle(page, 3500);
      await page.getByText('Vendor dan Harga', { exact: true }).first().waitFor({ timeout: 20_000 }).catch(() => undefined);
      const sec = await page.evaluate(() => {
        const t = document.body.innerText; const i = t.indexOf('Vendor dan Harga');
        if (i < 0) return null; const s = t.slice(i); const j = s.search(/\n(Jadwal Kapal|Data Armada|Riwayat|Jadwal Muat)/);
        return s.slice(0, j > 0 ? j : 1500);
      });
      res.v2[o.v2Code] = { st: d.st, status: x.status, hargaDPP: x.hargaDPP, ppnAmount: x.ppnAmount, pphAmount: x.pphAmount, totalHarga: x.totalHarga, extraCosts: x.extraCosts, invSt: inv.st, invoices: invRows, section: sec };
      save();
    }
    await page.goto(`/order/${T[0].v2Id}`, { waitUntil: 'domcontentloaded' }); await settle(page, 3500);
    res.v2.writes = v.writes;
  } finally { save(); await v.close(); }
});
