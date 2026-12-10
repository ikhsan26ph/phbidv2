import fs from 'node:fs';
import { test } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { getRoleCredentials } from '../../src/config/env';
// RH-22 (GET only): for every order with a migrated V2 invoice, open legacy uploadinvoice/{id} (admin) and download the invoice PDF(s).
const DIR = '/tmp/qa-probe/leg-inv';
const LIMIT = Number(process.env.LIMIT ?? 0);
test('legacy invoice pdf', async ({ browser }) => {
  test.setTimeout(3_600_000);
  const SRC = '/tmp/qa-probe/rh22-orders.json';
  test.skip(!fs.existsSync(SRC), `input ${SRC} not present (produced by rh22-order-pph discovery)`);
  fs.mkdirSync(DIR, { recursive: true });
  const od = JSON.parse(fs.readFileSync(SRC, 'utf8')) as Record<string, { data: any }>;
  const orders = Object.values(od).map((v) => v.data).filter(Boolean);
  const creds = getRoleCredentials('platform_admin')!;
  const out: any[] = fs.existsSync(`${DIR}/index.json`) ? JSON.parse(fs.readFileSync(`${DIR}/index.json`, 'utf8')) : [];
  const done = new Set(out.map((o) => o.orderCode));
  for (const sys of ['laut', 'darat'] as LegacySystem[]) {
    let list = orders.filter((o) => o.legacySource === sys.toUpperCase() && !done.has(o.orderCode));
    if (LIMIT) list = list.slice(0, LIMIT / 2);
    if (!list.length) continue;
    const { context, baseUrl } = await newLegacyContext(browser, sys);
    const page = await context.newPage();
    if (!(await legacyLogin(page, sys, baseUrl, creds)).ok) throw new Error(`login ${sys}`);
    for (const o of list) {
      const url = new URL(sys === 'laut' ? `order/uploadinvoice/${o.legacyId}` : `home/uploadinvoice/${o.legacyId}`, baseUrl).href;
      const rec: any = { orderCode: o.orderCode, sys, legacyId: o.legacyId, url, pdfs: [] };
      try {
        const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
        await page.waitForTimeout(1500);
        rec.status = resp?.status(); rec.final = page.url();
        rec.rows = await page.evaluate(() => [...document.querySelectorAll('table tr')].map((tr) => [...tr.querySelectorAll('th,td')].map((c) => (c.textContent ?? '').trim().replace(/\s+/g, ' '))));
        const hrefs: string[] = await page.evaluate(() => [...document.querySelectorAll('a[href]')].map((a) => (a as HTMLAnchorElement).href).filter((h) => /\.pdf/i.test(h) && /Uploads/i.test(h)));
        for (const [n, h] of [...new Set(hrefs)].entries()) {
          // In-page GET fetch: goes through the context route guard (unlike APIRequestContext).
          const r = await page.evaluate(async (href) => {
            const res = await fetch(href, { credentials: 'include' });
            const buf = new Uint8Array(await res.arrayBuffer());
            let bin = '';
            for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
            return { ok: res.ok, status: res.status, b64: res.ok ? btoa(bin) : '' };
          }, h);
          const f = `${DIR}/${o.orderCode}-${n}.pdf`;
          if (r.ok) fs.writeFileSync(f, Buffer.from(r.b64, 'base64'));
          rec.pdfs.push({ href: h, status: r.status, file: r.ok ? f : null });
        }
      } catch (e) { rec.error = String(e).slice(0, 300); }
      out.push(rec);
      fs.writeFileSync(`${DIR}/index.json`, JSON.stringify(out, null, 1));
    }
    await context.close();
  }
});
