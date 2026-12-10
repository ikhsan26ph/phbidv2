import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';

/** STEP8-UI-PROBE (read-only): V2 admin UI for vendor list/detail, "Bertindak untuk", master sopir/unit pages. No form submits. */
test('STEP8-UI-PROBE', async ({ browser }, info) => {
  tagTest(info, 'STEP8-UI-PROBE', { module: 'V2 admin master UI', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(10 * 60_000);
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const v = s as V2Session;
  const page = v.page;
  const api: string[] = [];
  page.on('response', (r) => { const u = r.url(); if (u.includes('/api/') && !/notifications|system\/status/.test(u)) api.push(`${r.request().method()} ${r.status()} ${u.replace(/^https:\/\/[^/]+/, '')}`); });
  const out: Record<string, unknown> = {};
  const snap = async (k: string) => {
    const a0 = api.length;
    await settle(page, 2500);
    out[k] = { url: page.url(), inputs: await page.evaluate(() => [...document.querySelectorAll('input')].filter((i) => (i as HTMLElement).offsetParent).map((i) => i.getAttribute('placeholder'))), buttons: await page.evaluate(() => [...document.querySelectorAll('main button, table button, [role=combobox]')].map((b) => `${(b.textContent ?? '').trim().slice(0, 30)}|${b.getAttribute('title') ?? b.getAttribute('aria-label') ?? ''}`).slice(0, 40)), rows: await page.locator('tbody tr').allInnerTexts().then((x) => x.slice(0, 3).map((t) => t.replace(/\s+/g, ' ').slice(0, 200))), text: (await page.locator('body').innerText()).split('Akun Saya').pop()!.slice(0, 1500), api: api.slice(Math.max(0, a0 - 20)) };
  };
  await page.goto('/manajemen-vendor'); await snap('vendorList');
  // row action on first row
  const row = page.locator('tbody tr').first();
  const btns = row.locator('button, a');
  out.vendorRowActions = await btns.evaluateAll((es) => es.map((e) => `${e.tagName}|${(e.textContent ?? '').trim()}|${e.getAttribute('title') ?? e.getAttribute('aria-label') ?? ''}|${(e as HTMLAnchorElement).href ?? ''}`));
  if (await btns.count()) { await btns.last().click().catch(() => undefined); await page.waitForTimeout(1000); out.vendorMenu = await page.evaluate(() => [...document.querySelectorAll('[role=menuitem], [role=menu] button, [role=menu] a')].map((e) => (e.textContent ?? '').trim())); await page.keyboard.press('Escape'); }
  await page.goto('/master/sopir'); await snap('sopir');
  await page.goto('/master/unit'); await snap('unit');
  // Bertindak untuk: open selector, list options only
  await page.goto('/master/barang'); await settle(page, 2000);
  const sel = page.getByText('Pilih shipper…').first();
  out.bertindakVisible = await sel.isVisible().catch(() => false);
  if (out.bertindakVisible) { await sel.click().catch(() => undefined); await page.waitForTimeout(1000); out.bertindakOptions = await page.evaluate(() => [...document.querySelectorAll('[role=option], [cmdk-item], li')].filter((e) => (e as HTMLElement).offsetParent).map((e) => (e.textContent ?? '').trim()).slice(0, 15)); await page.keyboard.press('Escape'); }
  fs.writeFileSync(path.resolve(__dirname, '../../data/extracts/step8-ui-probe.json'), JSON.stringify(out, null, 1));
  declareStatus(info, 'PASSED', 'probe');
});
