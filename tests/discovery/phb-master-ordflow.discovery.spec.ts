import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
/** PHB-MASTER-ORDFLOW (READ-ONLY, writes blocked): shipper "Lihat Penawaran" -> create order from a FCL penawaran (navigation only). */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
const NO = process.env.ORD_NO ?? 'FCL-NRM-01/181126';
let page: Page; const out: Record<string, unknown> = {};
const js = (l: Locator) => l.evaluate((e) => (e as HTMLElement).click());
async function snap(k: string) {
  out[k] = await page.evaluate(() => { const vis = (e: Element) => (e as HTMLElement).offsetParent !== null && !e.closest('aside, header'); return { url: location.pathname + location.search, headings: [...document.querySelectorAll('h1,h2,h3,h4')].filter(vis).map((h) => (h.textContent ?? '').trim()), buttons: [...new Set([...document.querySelectorAll('button, a')].filter(vis).map((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 60))], labels: [...document.querySelectorAll('label')].filter(vis).map((l) => (l.textContent ?? '').replace(/\s+/g, ' ').trim()).slice(0, 40), inputs: [...document.querySelectorAll('input, textarea')].filter(vis).map((i) => `${(i as HTMLInputElement).type}:${i.getAttribute('placeholder') ?? ''}:${(i as HTMLInputElement).value}`).slice(0, 30), errors: [...document.querySelectorAll('p, span')].filter(vis).map((e) => (e.textContent ?? '').trim()).filter((t) => /harus|wajib|minimal|tidak dapat/i.test(t) && t.length < 140) }; });
  fs.writeFileSync(path.join(DIR, 'ordflow.json'), JSON.stringify(out, null, 1));
  await page.screenshot({ path: path.join(DIR, `ordflow-${k}.png`), fullPage: true }).catch(() => undefined);
}
test('PHB-MASTER-ORDFLOW', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-ORDFLOW', { module: 'peta order dari penawaran (read-only)', layers: ['UI'], roles: ['shipper_a'] });
  test.setTimeout(15 * 60_000);
  const s = await openV2Session(browser, 'shipper_a'); if ('error' in s) block(info, s.error); const S = s as V2Session; page = S.page;
  const net: string[] = [];
  page.on('requestfailed', (r) => net.push(`FAILED ${r.method()} ${r.url().replace(/^https:\/\/[^/]+/, '')} ${r.failure()?.errorText}`));
  page.on('response', async (r) => { if (r.url().includes('/api/') && r.status() >= 400) net.push(`${r.status()} ${r.request().method()} ${r.url().replace(/^https:\/\/[^/]+/, '')} ${(await r.text().catch(() => '')).slice(0, 200)}`); });
  out.net = net;
  if (process.env.ORD_URL) {
    await page.goto(process.env.ORD_URL, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 6000); await page.waitForTimeout(3000);
    await snap('direct-1');
    for (let i = 2; i <= 5; i++) { const nx = page.getByRole('button', { name: 'Selanjutnya', exact: true }); if (!(await nx.count())) break; await js(nx); await settle(page, 3000); await snap(`direct-${i}`); }
    out.writes = S.writes.map((w) => `${w.method} ${w.path}`); fs.writeFileSync(path.join(DIR, 'ordflow.json'), JSON.stringify(out, null, 1));
    await S.close(); declareStatus(info, 'PASSED', 'discovery (read-only)'); return;
  }
  await page.goto('/lelang', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 3000);
  const found = await page.evaluate((no) => { const el = [...document.querySelectorAll('*')].find((e) => e.children.length === 0 && (e.textContent ?? '').trim() === no); let p: HTMLElement | null = el ? (el as HTMLElement).parentElement : null; while (p && !(p.querySelectorAll('button').length >= 1 && p.getBoundingClientRect().width > 600)) p = p.parentElement; if (p) p.setAttribute('data-qa-card', '1'); return !!p; }, NO);
  out.found = found;
  if (found) { await js(page.locator('[data-qa-card] button').last()); await page.waitForTimeout(800); out.menu = await page.locator('[role=menuitem]:visible, [role=menu] *:visible').allInnerTexts().catch(() => []); }
  const lp = page.locator('[role=menuitem]:visible, button:visible, a:visible').filter({ hasText: /Lihat Penawaran/i }).first();
  if (await lp.count()) { await js(lp); await settle(page, 3000); await snap('lihat-penawaran'); }
  const cand = page.locator('button:visible, a:visible').filter({ hasText: /Buat Order|Pilih|Order/i });
  out.orderButtons = await cand.allInnerTexts();
  const b = page.locator('button:visible, a:visible').filter({ hasText: /^\s*(Pesan|Buat Order|Pilih Penawaran)\s*$/i }).first();
  if (await b.count()) {
    await js(b); await settle(page, 6000); await page.waitForTimeout(4000); await snap('after-order-button');
    for (let i = 1; i <= 3; i++) {
      const nx = page.getByRole('button', { name: 'Selanjutnya', exact: true });
      if (!(await nx.count())) break;
      await js(nx); await settle(page, 3000); await snap(`order-step-${i + 1}`);
    }
  }
  out.writes = S.writes.map((w) => `${w.method} ${w.path}`);
  fs.writeFileSync(path.join(DIR, 'ordflow.json'), JSON.stringify(out, null, 1));
  await S.close(); declareStatus(info, 'PASSED', 'discovery (read-only)');
});
