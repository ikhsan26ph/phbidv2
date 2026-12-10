import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Locator } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';

/** PHB-MASTER-PELFLOW (READ-ONLY session, writes blocked): transporter "Input Harga" form on an open FCL lelang. */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
const LELANG = process.env.PEL_LELANG ?? 'e87f8979-2852-5ad1-a6d5-7e2042c59c89';
test('PHB-MASTER-PELFLOW', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-PELFLOW', { module: 'Spek PHB003: form input harga FCL (read-only)', layers: ['UI'], roles: ['transporter'] });
  test.setTimeout(15 * 60_000);
  const s = await openV2Session(browser, 'transporter'); if ('error' in s) block(info, s.error);
  const S = s as V2Session; const page = S.page;
  const js = (l: Locator) => l.evaluate((e) => (e as HTMLElement).click());
  const out: Record<string, unknown> = {};
  const snap = async (k: string) => {
    out[k] = await page.evaluate(() => {
      const vis = (e: Element) => (e as HTMLElement).offsetParent !== null && !e.closest('aside, header');
      return { url: location.pathname, headings: [...document.querySelectorAll('h1,h2,h3,h4')].filter(vis).map((h) => (h.textContent ?? '').trim()), labels: [...document.querySelectorAll('label')].filter(vis).map((l) => (l.textContent ?? '').replace(/\s+/g, ' ').trim()), buttons: [...new Set([...document.querySelectorAll('button')].filter(vis).map((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 60))], inputs: [...document.querySelectorAll('input, textarea')].filter(vis).map((i) => `${(i as HTMLInputElement).type}:${i.getAttribute('placeholder') ?? ''}`) };
    });
    fs.writeFileSync(path.join(DIR, 'pelflow.json'), JSON.stringify(out, null, 1));
    await page.screenshot({ path: path.join(DIR, `pelflow-${k}.png`), fullPage: true }).catch(() => undefined);
  };
  for (const u of [`/vendor-portal/lelang/${LELANG}`, `/vendor-portal/lelang/${LELANG}/input-harga`, `/vendor-portal/penawaran/input-harga/${LELANG}`]) {
    await page.goto(u, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 3000);
    await snap(`url-${u.split('/').slice(-2).join('-')}`);
  }
  await page.goto(`/vendor-portal/lelang/${LELANG}`, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 3000);
  const b = page.locator('button:visible, a:visible').filter({ hasText: /Input Harga|Tambah Harga/i }).first();
  out.inputHargaButton = await b.count();
  if (await b.count()) { await js(b); await settle(page, 3000); await snap('after-click-input-harga'); }
  const pel = page.locator('button:visible').filter({ hasText: /Pilih Pelayaran/i }).first();
  if (await pel.count()) { await js(pel); await page.waitForTimeout(1000); out.pelayaranOptions = await page.locator('[role=option]:visible, li:visible').allInnerTexts(); await snap('pelayaran-open'); await page.keyboard.press('Escape'); }
  out.writes = S.writes.map((w) => `${w.method} ${w.path}`);
  fs.writeFileSync(path.join(DIR, 'pelflow.json'), JSON.stringify(out, null, 1));
  await S.close(); declareStatus(info, 'PASSED', 'discovery (read-only)');
});
