import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';

/** STEP7-PROBE (read-only): how does a V2 invoice open from /monitoring-invoice? Lists buttons; never clicks PDF/Cetak. */
test('STEP7-PROBE', async ({ browser }, info) => {
  tagTest(info, 'STEP7-PROBE', { module: 'V2 / monitoring invoice detail', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(5 * 60_000);
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const v = s as V2Session;
  const page = v.page;
  const api: string[] = [];
  page.on('response', (r) => { if (r.url().includes('/api/')) api.push(`${r.request().method()} ${r.status()} ${r.url().replace(/^https:\/\/[^/]+/, '')}`); });
  await page.goto('/monitoring-invoice', { waitUntil: 'domcontentloaded' });
  await settle(page, 3000);
  const btn = () => page.evaluate(() => [...document.querySelectorAll('button, a')].filter((b) => (b as HTMLElement).offsetParent).map((b) => `${b.tagName}|${(b.textContent ?? '').trim().slice(0, 40)}|${b.getAttribute('aria-label') ?? ''}|${(b as HTMLAnchorElement).href ?? ''}`).filter((t) => !t.startsWith('A||')).slice(0, 80));
  const out: Record<string, unknown> = { b0: await btn() };
  await page.getByRole('button', { name: /^Filter\b/ }).first().click();
  await page.getByPlaceholder('Masukkan No. Invoice').fill('ASFF/4200023');
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Terapkan' }).click();
  await settle(page, 3000);
  out.rowHtml = await page.evaluate(() => [...document.querySelectorAll('table tbody tr')].slice(0, 3).map((tr) => tr.outerHTML.slice(0, 3000)));
  out.b1 = await btn();
  const a0 = api.length;
  await page.getByRole('button', { name: /^Filter\b/ }).first().click();
  await settle(page, 800);
  const row = page.locator('tbody tr').filter({ hasText: 'ORDD00002201' }).first();
  out.rowCells = await row.evaluate((tr) => [...tr.querySelectorAll('button, a, svg')].map((e) => `${e.tagName}|${e.getAttribute('aria-label') ?? ''}|${e.getAttribute('title') ?? ''}|${e.getAttribute('class')?.slice(0, 60) ?? ''}|${(e as HTMLAnchorElement).href ?? ''}`)).catch((e) => [String(e).slice(0, 200)]);
  const actions = row.locator('button');
  out.nActions = await actions.count();
  if (out.nActions) {
    await actions.last().click().catch((e) => { out.clickErr = String(e).slice(0, 200); });
    await settle(page, 1200);
    await page.screenshot({ path: path.resolve(__dirname, '../../data/extracts/step7-probe-menu.png') });
    out.menuItems = await page.evaluate(() => [...document.querySelectorAll('button, a, [role=menuitem], li')].filter((b) => (b as HTMLElement).offsetParent && b.getBoundingClientRect().top > 0).map((b) => `${b.tagName}|${b.getAttribute('role') ?? ''}|${(b.textContent ?? '').trim().slice(0, 40)}`).slice(-25));
    const det = page.locator('button, a, [role=menuitem]').filter({ hasText: /^\s*(Lihat\s*)?Detail|^\s*Lihat\s*$/i }).filter({ visible: true }).first();
    if (await det.count()) {
      const a0 = api.length;
      await det.click();
      await settle(page, 3000);
      out.urlAfterDetail = page.url();
      out.apiAfterDetail = api.slice(a0);
      out.b2 = await btn();
      out.text2 = (await page.locator('body').innerText()).split('Manajemen Invoice').slice(1).join('|').slice(0, 5000);
    }
  }
  fs.writeFileSync(path.resolve(__dirname, '../../data/extracts/step7-probe.json'), JSON.stringify(out, null, 2));
  await page.screenshot({ path: path.resolve(__dirname, '../../data/extracts/step7-probe.png'), fullPage: true });
  declareStatus(info, 'PASSED', 'probe');
});
