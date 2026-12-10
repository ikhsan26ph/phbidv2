import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';

/**
 * PHB-MASTER-RELFLOW (READ-ONLY session: every write is blocked by the guard). Walks the "Buat Lelang" (FTL and FCL) and
 * "Tambah Barang" forms step by step with existing master data, to learn the controls before the relation test.
 * Nothing is saved. Output: relflow.json + relflow-*.png
 */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
const out: Record<string, unknown> = { at: new Date().toISOString() };
let page: Page;
const js = (l: Locator) => l.evaluate((e) => (e as HTMLElement).click());
const save = () => fs.writeFileSync(path.join(DIR, 'relflow.json'), JSON.stringify(out, null, 1));

async function snap(key: string) {
  out[key] = await page.evaluate(() => {
    const vis = (e: Element) => (e as HTMLElement).offsetParent !== null && !e.closest('aside, header');
    return {
      url: location.pathname,
      headings: [...document.querySelectorAll('h1,h2,h3,h4')].filter(vis).map((h) => (h.textContent ?? '').trim()),
      labels: [...document.querySelectorAll('label')].filter(vis).map((l) => (l.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean),
      buttons: [...new Set([...document.querySelectorAll('button')].filter(vis).map((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 60))],
      inputs: [...document.querySelectorAll('input, textarea, select')].filter(vis).map((i) => `${i.tagName.toLowerCase()}:${(i as HTMLInputElement).type}:${i.getAttribute('placeholder') ?? ''}:${(i as HTMLInputElement).value ?? ''}`),
      errors: [...document.querySelectorAll('p, span')].filter(vis).map((e) => (e.textContent ?? '').trim()).filter((t) => /harus|wajib|tidak boleh|minimal|maksimal/i.test(t) && t.length < 120),
    };
  });
  save();
  await page.screenshot({ path: path.join(DIR, `relflow-${key}.png`), fullPage: true }).catch(() => undefined);
}
async function pick(trigger: string, option: string | RegExp, search?: string, nth = 0) {
  await js(page.getByRole('button', { name: trigger, exact: true }).nth(nth)); await page.waitForTimeout(700);
  if (search) { const c = page.locator("input[placeholder^='Cari']:visible").last(); if (await c.count()) { await c.pressSequentially(search, { delay: 25 }); await page.waitForTimeout(1200); } }
  const opt = typeof option === 'string' ? page.locator(`text="${option}" >> visible=true`).last() : page.locator('[role=option]:visible, li:visible, button:visible').filter({ hasText: option }).first();
  await js(opt); await page.waitForTimeout(700);
}
async function step(name: string, fn: () => Promise<unknown>) {
  try { const r = await fn(); if (r !== undefined) out[`${name}-result`] = r; } catch (e) { out[`${name}-error`] = String(e).slice(0, 300); }
  save();
}

test('PHB-MASTER-RELFLOW', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-RELFLOW', { module: 'Spek PHB001-003: peta alur lelang/barang (read-only)', layers: ['UI'], roles: ['shipper_a'] });
  test.setTimeout(30 * 60_000);
  const s = await openV2Session(browser, 'shipper_a'); if ('error' in s) block(info, s.error);
  const S = s as V2Session; page = S.page;
  const apis: string[] = [];
  page.on('response', (r) => { if (r.url().includes('/api/') && !/notif|system\/status|auth\//.test(r.url())) apis.push(`${r.request().method()} ${r.status()} ${r.url().replace(/^https:\/\/[^/]+/, '').slice(0, 130)}`); });

  // ---------------- Lelang FTL
  await page.goto('/lelang/buat', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
  await step('ftl-jenis', async () => { await js(page.getByText('FTL', { exact: true }).first()); await page.waitForTimeout(800); });
  await step('ftl-durasi', async () => {
    await js(page.getByRole('button', { name: 'Pilih Durasi Lelang', exact: true }).first()); await page.waitForTimeout(700);
    const opts = await page.locator('[role=option]:visible, li:visible').allInnerTexts();
    await js(page.locator('[role=option]:visible, li:visible').first()); await page.waitForTimeout(600);
    return opts;
  });
  await snap('ftl-1-after-durasi');
  await step('ftl-date-pickers', async () => {
    // open each date/time input and record the calendar widget
    const res: unknown[] = [];
    const inputs = page.locator('input[placeholder*="DD/MM/YYYY"]:visible, input[placeholder*="dd/mm"]:visible');
    const n = await inputs.count();
    for (let i = 0; i < n; i++) {
      const inp = inputs.nth(i);
      await inp.evaluate((e) => (e as HTMLElement).click()); await page.waitForTimeout(800);
      const cal = await page.evaluate(() => [...document.querySelectorAll('[class*=calendar], [class*=flatpickr], [class*=picker], [role=dialog], [role=grid]')].filter((e) => (e as HTMLElement).offsetParent !== null).map((e) => `${e.className}`.slice(0, 80) + ' :: ' + (e.textContent ?? '').replace(/\s+/g, ' ').slice(0, 200)));
      await page.screenshot({ path: path.join(DIR, `relflow-ftl-datepicker-${i}.png`) }).catch(() => undefined);
      res.push({ i, placeholder: await inp.getAttribute('placeholder'), cal: cal.slice(0, 3) });
      await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    }
    return res;
  });
  await snap('ftl-1-before-fill');
  await step('ftl-fill-step1', async () => {
    await pick('Pilih Jenis Armada', /./);
    await page.locator("input[placeholder='Masukkan Nama Pengirim']").fill('QA RELFLOW (tidak disimpan)');
    await pick('Pilih Provinsi', 'Jawa Timur', 'Jawa Timur', 0);
    await pick('Pilih Kota/Kab.', 'Kota Surabaya', 'Surabaya', 0);
    await page.locator("textarea[placeholder='Masukkan Alamat Asal']").fill('Jl. QA (tidak disimpan)');
    await page.locator("input[placeholder='Masukkan PIC Pengirim']").fill('QA PIC');
    await page.locator("input[placeholder='Masukkan No. WhatsApp PIC']").nth(0).fill('081200000001');
    await page.locator("input[placeholder='Masukkan Nama Penerima']").fill('QA RELFLOW Penerima');
    await pick('Pilih Provinsi', 'Jawa Timur', 'Jawa Timur', 0);
    await pick('Pilih Kota/Kab.', 'Kota Malang', 'Malang', 0);
    await page.locator("textarea[placeholder='Masukkan Alamat Tujuan']").fill('Jl. QA 2 (tidak disimpan)');
    await page.locator("input[placeholder='Masukkan PIC Penerima']").fill('QA PIC 2');
    await page.locator("input[placeholder='Masukkan No. WhatsApp PIC']").nth(1).fill('081200000002');
  });
  await step('ftl-fill-durasi-tanggal-armada', async () => {
    const res: Record<string, unknown> = {};
    await js(page.locator('button:not(aside *)').filter({ hasText: /^\s*Pilih Durasi Lelang\s*$/ }).first()); await page.waitForTimeout(600);
    await js(page.locator('text="1 Hari" >> visible=true').last()); await page.waitForTimeout(500);
    const pk = page.locator('text="DD/MM/YYYY hh:mm" >> visible=true');
    res.pickerCount = await pk.count();
    const typed: unknown[] = [];
    for (let i = 0; i < 3; i++) {
      const cnt = await pk.count();
      if (!cnt) break;
      await pk.first().click({ force: true }).catch((e) => typed.push({ i, clickErr: String(e).slice(0, 80) }));
      await page.waitForTimeout(800);
      await page.screenshot({ path: path.join(DIR, `relflow-picker-${i}.png`) }).catch(() => undefined);
      const popup = await page.evaluate(() => [...document.querySelectorAll('div')].filter((d) => (d as HTMLElement).offsetParent && /Sen|Sel|Rab|Min|Mon|Tue|Jan|Feb|Des|Nov/.test(d.textContent ?? '') && (d.textContent ?? '').length < 600 && d.getBoundingClientRect().height > 150).map((d) => (d.textContent ?? '').replace(/\s+/g, ' ').slice(0, 300)).slice(-1));
      // pick day 28 and hour 08 like the order helper, then close
      await page.locator('text="28" >> visible=true').first().click().catch((e) => typed.push({ i, dayErr: String(e).slice(0, 60) }));
      await page.waitForTimeout(400);
      await page.locator('text="08" >> visible=true').first().click().catch((e) => typed.push({ i, hourErr: String(e).slice(0, 60) }));
      await page.waitForTimeout(400);
      await page.getByText('Informasi Umum', { exact: true }).last().click().catch(() => undefined);
      typed.push({ i, popup });
    }
    res.typed = typed;
    await js(page.locator('button:not(aside *)').filter({ hasText: /^\s*Pilih Jenis Armada\s*$/ }).first()); await page.waitForTimeout(700);
    const armadaOpts = await page.locator('[role=option]:visible, li:visible').allInnerTexts().catch(() => []);
    res.armadaOptsSample = armadaOpts.slice(0, 5);
    await page.locator('text="CDD Box" >> visible=true').last().click().catch((e) => { res.armadaErr = String(e).slice(0, 80); });
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape').catch(() => undefined);
    res.afterTexts = await page.evaluate(() => [...document.querySelectorAll('button, div, span')].filter((e) => (e as HTMLElement).offsetParent && e.children.length === 0 && /\d{2}\/\d{2}\/\d{4}/.test(e.textContent ?? '')).map((e) => (e.textContent ?? '').trim()).slice(0, 8));
    return res;
  });
  await snap('ftl-1-filled');
  await step('ftl-next1', async () => { await js(page.getByRole('button', { name: 'Selanjutnya', exact: true })); await settle(page, 2500); });
  await snap('ftl-2');
  await step('ftl-next2', async () => { await js(page.getByRole('button', { name: 'Selanjutnya', exact: true })); await settle(page, 2500); });
  await snap('ftl-3');

  // ---------------- Lelang FCL (step 1 only, for the pelayaran path)
  await page.goto('/lelang/buat', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
  await step('fcl-jenis', async () => { await js(page.getByText('FCL', { exact: true }).first()); await page.waitForTimeout(1000); });
  await snap('fcl-1');

  // ---------------- Tambah Barang
  await page.goto('/master/barang/tambah', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
  await step('barang-kemasan-options', async () => {
    await js(page.getByRole('button', { name: 'Pilih Kemasan', exact: true }).first()); await page.waitForTimeout(900);
    const o = await page.locator('[role=option]:visible, li:visible').allInnerTexts();
    await page.keyboard.press('Escape');
    return o;
  });
  await snap('barang-tambah');
  out.apis = [...new Set(apis)];
  out.writes = S.writes.map((w) => `${w.method} ${w.path} ${w.status}`);
  save();
  await S.close();
  declareStatus(info, 'PASSED', 'discovery (read-only)');
});
