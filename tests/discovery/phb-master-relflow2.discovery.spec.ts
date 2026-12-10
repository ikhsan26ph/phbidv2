import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';

/** PHB-MASTER-RELFLOW2 (READ-ONLY session, writes blocked): Lelang Kontrak form + Order FCL "pilih penawaran" flow. */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
const out: Record<string, unknown> = {};
let page: Page;
const js = (l: Locator) => l.evaluate((e) => (e as HTMLElement).click());
const save = () => fs.writeFileSync(path.join(DIR, 'relflow2.json'), JSON.stringify(out, null, 1));
async function snap(k: string) {
  out[k] = await page.evaluate(() => {
    const vis = (e: Element) => (e as HTMLElement).offsetParent !== null && !e.closest('aside, header');
    return { url: location.pathname + location.search, headings: [...document.querySelectorAll('h1,h2,h3,h4')].filter(vis).map((h) => (h.textContent ?? '').trim()), labels: [...document.querySelectorAll('label')].filter(vis).map((l) => (l.textContent ?? '').replace(/\s+/g, ' ').trim()), buttons: [...new Set([...document.querySelectorAll('button, a')].filter(vis).map((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 70))], inputs: [...document.querySelectorAll('input, textarea')].filter(vis).map((i) => `${(i as HTMLInputElement).type}:${i.getAttribute('placeholder') ?? ''}:${(i as HTMLInputElement).value}`), errors: [...document.querySelectorAll('p, span')].filter(vis).map((e) => (e.textContent ?? '').trim()).filter((t) => /harus|wajib|minimal/i.test(t) && t.length < 120) };
  });
  save();
  await page.screenshot({ path: path.join(DIR, `relflow2-${k}.png`), fullPage: true }).catch(() => undefined);
}
test('PHB-MASTER-RELFLOW2', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-RELFLOW2', { module: 'Spek PHB001-003: peta lelang kontrak + order FCL dari penawaran (read-only)', layers: ['UI'], roles: ['shipper_a'] });
  test.setTimeout(20 * 60_000);
  const s = await openV2Session(browser, 'shipper_a'); if ('error' in s) block(info, s.error);
  const S = s as V2Session; page = S.page;
  const apis: string[] = [];
  page.on('response', (r) => { if (r.url().includes('/api/') && !/notif|system\/status|auth\//.test(r.url())) apis.push(`${r.request().method()} ${r.status()} ${r.url().replace(/^https:\/\/[^/]+/, '').slice(0, 140)}`); });
  // Lelang kontrak
  await page.goto('/lelang-kontrak/buat', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 3000);
  await snap('kontrak-1');
  const per = page.locator('button:visible').filter({ hasText: /Pilih Periode Kontrak/i }).first();
  if (await per.count()) { await js(per); await page.waitForTimeout(900); out.periodeOptions = await page.locator('[role=option]:visible, li:visible').allInnerTexts(); await snap('kontrak-periode-open'); await page.keyboard.press('Escape'); }
  const buat = page.locator('button:visible, label:visible').filter({ hasText: /Buat Periode Kontrak/i }).first();
  if (await buat.count()) { await js(buat); await page.waitForTimeout(1000); await snap('kontrak-buat-periode'); }
  // Order FCL from penawaran
  for (const u of ['/order/pilih-penawaran', '/order/buat-dari-lelang']) {
    await page.goto(u, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 3000);
    await snap(`order-${u.split('/').pop()}`);
  }
  await page.goto('/order/buat', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
  await js(page.getByText('FCL', { exact: true }).first()); await page.waitForTimeout(1500);
  await snap('order-buat-fcl');
  // FCL lelang step1 -> step2 peserta (Saksa?) + time picker look
  await page.goto('/lelang/buat', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
  await js(page.getByText('FCL', { exact: true }).first()); await page.waitForTimeout(1200);
  const pick = async (trigger: RegExp, opt?: string, search?: string) => {
    await js(page.locator('button:visible').filter({ hasText: trigger }).first()); await page.waitForTimeout(700);
    if (search) { const c = page.locator("input[placeholder^='Cari']:visible").last(); if (await c.count()) { await c.fill(search); await page.waitForTimeout(1200); } }
    if (opt) await js(page.locator(`text="${opt}" >> visible=true`).last()); else await js(page.locator('[role=option]:visible, li:visible').first());
    await page.waitForTimeout(600);
  };
  try {
    await pick(/^\s*Pilih Pelabuhan Asal\s*$/, 'Tanjung Perak (SUB)', 'Tanjung Perak');
    await js(page.locator('button:visible').filter({ hasText: /^\s*Pilih Pelabuhan Tujuan\s*$/ }).first()); await page.waitForTimeout(700);
    await page.locator("input[placeholder^='Cari']:visible").last().fill('Makassar'); await page.waitForTimeout(1200);
    await js(page.locator('text=/Makassar/ >> visible=true').last()); await page.waitForTimeout(600);
    await pick(/^\s*Pilih Durasi Lelang\s*$/, '1 Jam');
    await page.locator('text="DD/MM/YYYY hh:mm" >> visible=true').first().click({ force: true }); await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(DIR, 'relflow2-timepicker.png') });
    out.timepicker = await page.evaluate(() => [...document.querySelectorAll('div, ul')].filter((d) => (d as HTMLElement).offsetParent && /Desember/.test(d.textContent ?? '') && d.getBoundingClientRect().height > 150).map((d) => (d.textContent ?? '').replace(/\s+/g, ' ').slice(0, 600)).slice(-1));
    await page.keyboard.press('Escape');
  } catch (e) { out.fclErr = String(e).slice(0, 300); }
  await snap('fcl-step1');
  out.apis = [...new Set(apis)];
  out.writes = S.writes.map((w) => `${w.method} ${w.path}`);
  save();
  await S.close(); declareStatus(info, 'PASSED', 'discovery (read-only)');
});
