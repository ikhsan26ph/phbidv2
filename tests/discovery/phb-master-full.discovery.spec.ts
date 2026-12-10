import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getConfig } from '../../src/config/env';

/**
 * PHB-MASTER-FULL (WRITES on STAGING; user approval 2026-12-01 "oke aku setuju, lanjutkan!" for the full feature test of
 * PHB001-003). Cases A-H per master: list/paging/sort, filter, tambah (validation, duplicates, multi row, long names),
 * Pelayaran logo files, Import/Download Template, edit, hapus, riwayat. Only NEW rows named `QATEST<yyyymmddHHMM> ...`
 * are edited/deleted (guard); duplicates are tested against our own QA rows so migrated data is never duplicated.
 * Everything created is deleted at the end. Output: data/extracts/phb-master/full-<mode>.json + screenshots full-*.png
 * PHB_FULL_ONLY=provinsi,kota,kemasan,pelayaran limits the masters; PHB_CLEAN_TAGS=... cleans leftovers of earlier runs.
 */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
const FILES = path.resolve(__dirname, '../../data/qa-files');
const pad = (n: number) => String(n).padStart(2, '0');
const d = new Date();
const NAME_TAG = `QATEST${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}`;
const CLEAN_TAGS = [NAME_TAG, ...(process.env.PHB_CLEAN_TAGS ?? '').split(',').map((x) => x.trim()).filter(Boolean)];
const isQa = (t: string) => CLEAN_TAGS.some((g) => t.includes(g));
const ONLY = (process.env.PHB_FULL_ONLY ?? 'provinsi,kota,kemasan,pelayaran').split(',');
const OUT = path.join(DIR, `full-${ONLY.join('-')}.json`);
const API: Record<string, string> = { provinsi: 'provinces', kota: 'city', kemasan: 'kemasans', pelayaran: 'pelayarans' };
const PH: Record<string, RegExp> = { provinsi: /^Masukkan Provinsi$/i, kota: /^Masukkan Kota$/i, kemasan: /^Masukkan Nama Kemasan$/i, pelayaran: /^Masukkan Nama Pelayaran$/i };
const FILTER_PH: Record<string, RegExp> = { provinsi: /Masukkan Provinsi/i, kota: /Masukkan nama kota/i, kemasan: /Masukkan Nama Kemasan/i, pelayaran: /Masukkan Nama Pelayaran/i };
const LOGO_OK = path.join(FILES, 'logo-ok.png');

let S: V2Session;
const log: Array<Record<string, unknown>> = [];
const save = (extra: Record<string, unknown> = {}) => fs.writeFileSync(OUT, JSON.stringify({ nameTag: NAME_TAG, at: new Date().toISOString(), ...extra, log }, null, 1));
const P = (x: string) => `${NAME_TAG} ${x}`;

async function msgs(page: Page, ms = 4000): Promise<string[]> {
  const all = new Set<string>(); const end = Date.now() + ms;
  while (Date.now() < end) {
    for (const t of await page.evaluate(() => [...document.querySelectorAll('[role=alert], [data-sonner-toast], [class*=toast], [class*=error], [class*=text-red], [class*=invalid], p, span')]
      .filter((e) => !e.closest('aside, header, table'))
      .map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim())
      .filter((t) => t && t.length < 220 && /berhasil|gagal|sudah|wajib|harus|tidak boleh|duplikat|terdaftar|digunakan|error|kosong|maksimal|format|tidak valid|melebihi|karakter|ukuran|sama|baris/i.test(t)))) all.add(t);
    await page.waitForTimeout(300);
  }
  return [...all].slice(0, 15);
}

async function step<T>(name: string, fn: () => Promise<T>): Promise<T | undefined> {
  const w0 = S.writes.length; const rec: Record<string, unknown> = { step: name };
  try { const r = await fn(); if (r !== undefined) rec.result = r; } catch (e) { rec.error = String(e).slice(0, 300); }
  await S.page.waitForTimeout(600);
  rec.writes = S.writes.slice(w0).map((w) => ({ m: w.method, p: w.path, st: w.status, body: (w.body ?? '').slice(0, 400), resp: (w.response ?? '').slice(0, 400) }));
  rec.url = new URL(S.page.url()).pathname;
  log.push(rec); save();
  await S.page.screenshot({ path: path.join(DIR, `full-${String(log.length).padStart(3, '0')}-${name.replace(/[^\w]+/g, '-').slice(0, 60)}.png`), fullPage: true }).catch(() => undefined);
  return rec.result as T | undefined;
}

async function apiGet(p: string): Promise<any> {
  const api = getConfig().apiBaseUrl.replace(/\/$/, '');
  return S.page.evaluate(async ({ u, auth }) => {
    const r = await fetch(u, { method: 'GET', headers: auth ? { Authorization: auth } : {} });
    return { st: r.status, j: await r.json().catch(() => null) };
  }, { u: `${api}/${p}`, auth: S.authHeader() });
}
async function allRows(m: string): Promise<any[]> {
  const out: any[] = [];
  for (let pg = 1; pg <= 20; pg++) {
    const r = await apiGet(`${API[m]}?page=${pg}&limit=100`);
    const rows: any[] = r.j?.data ?? []; out.push(...rows);
    if (rows.length < 100) break;
  }
  return out;
}
const qaRows = async (m: string) => (await allRows(m)).filter((x) => isQa(String(x.name ?? ''))).map((x) => ({ id: x.id, name: x.name, status: x.status, provinceId: x.provinceId, logoUrl: x.logoUrl }));

const listInfo = (page: Page) => page.evaluate(() => /Menampilkan[^\n]*data/.exec(document.body.innerText)?.[0] ?? '');
const tableRows = (page: Page) => page.evaluate(() => [...document.querySelectorAll('table tbody tr')].map((r) => { const td = [...r.querySelectorAll('td')]; return td.length ? td.map((c) => (c.textContent ?? '').trim()) : [...r.children].map((c) => (c.textContent ?? '').trim()); }).filter((c) => c.length > 2 || (c.length && c.join('').length > 10)));

async function gotoList(m: string) { await S.page.goto(`/master/${m}`, { waitUntil: 'domcontentloaded' }); await settle(S.page, 1800); await S.page.locator('table tbody tr').first().waitFor({ timeout: 20_000 }).catch(() => undefined); }
/** Sticky header can cover buttons after scrolling: click through the DOM element itself. */
async function jsClick(l: Locator) { await l.evaluate((e) => (e as HTMLElement).click()); }
async function openFilter(m: string): Promise<Locator> {
  const ter = S.page.locator('button:not(aside *)').filter({ hasText: /^\s*Terapkan\s*$/ }).first();
  if (!(await ter.isVisible().catch(() => false))) { await jsClick(S.page.locator('button:not(aside *)').filter({ hasText: /^\s*Filter\s*$/ }).first()); await S.page.waitForTimeout(800); }
  return S.page.getByPlaceholder(FILTER_PH[m]).first();
}
async function pickListbox(trigger: Locator, option: string, search?: string) {
  await jsClick(trigger); await S.page.waitForTimeout(700);
  const cari = S.page.locator("input[placeholder^='Cari']:visible").last();
  if (search && (await cari.count())) { await cari.fill(search); await S.page.waitForTimeout(900); }
  const opt = S.page.locator('[role=option]:visible, [role=listbox] *:visible').filter({ hasText: new RegExp(`^\\s*${option.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`) }).last();
  if (await opt.count()) await jsClick(opt); else await jsClick(S.page.locator(`text="${option}" >> visible=true`).last());
  await S.page.waitForTimeout(500);
}
async function applyFilter(m: string, name: string, status?: 'Aktif' | 'Tidak Aktif', prov?: string) {
  await gotoList(m);
  const inp = await openFilter(m);
  await inp.fill(name);
  if (status) {
    const sel = S.page.locator('select:not(header select)').filter({ has: S.page.locator('option', { hasText: 'Tidak Aktif' }) }).first();
    if (await sel.count()) await sel.selectOption({ label: status });
    else {
      const trig = S.page.locator('button[aria-haspopup=listbox]:not(aside *)').filter({ hasText: /^\s*(Pilih Status|Semua Status|Aktif|Tidak Aktif|)\s*$/ }).last();
      await jsClick(trig); await S.page.waitForTimeout(700);
      await jsClick(S.page.locator('[role=option]:visible').filter({ hasText: new RegExp(`^\\s*${status}\\s*$`) }).first()); await S.page.waitForTimeout(500);
    }
  }
  if (prov) await pickListbox(S.page.locator('button:not(aside *)').filter({ hasText: /^\s*Pilih Provinsi\s*$/ }).first(), prov, prov);
  await jsClick(S.page.locator('button:not(aside *)').filter({ hasText: /^\s*Terapkan\s*$/ }).first());
  await settle(S.page, 1500);
  return { info: await listInfo(S.page), rows: (await tableRows(S.page)).slice(0, 8).map((r) => r.slice(1, 4).join(' | ')) };
}

async function openTambah(m: string) { await S.page.goto(`/master/${m}/tambah`, { waitUntil: 'domcontentloaded' }); await settle(S.page, 1800); }
async function addRow() { await S.page.locator('button:not(aside *)').filter({ hasText: /Tambah Baris Input/ }).first().click(); await S.page.waitForTimeout(700); }
async function pickProv(i: number, prov: string) {
  const trig = S.page.locator('button:not(aside *):not(header *)').filter({ hasText: /^\s*Pilih Provinsi\s*$/ }).nth(0);
  await trig.click(); await S.page.waitForTimeout(700);
  const cari = S.page.locator("input[placeholder^='Cari']:visible").last(); if (await cari.count()) { await cari.fill(prov); await S.page.waitForTimeout(1000); }
  await S.page.locator(`text="${prov}" >> visible=true`).last().click(); await S.page.waitForTimeout(500);
  return i;
}
async function setLogo(i: number, file: string) {
  const inp = S.page.locator('input[type=file]:not([accept*=xls])').nth(i);
  await inp.setInputFiles(file); await S.page.waitForTimeout(800);
}
async function simpan() { await S.page.locator('button:not(aside *):not(header *)').filter({ hasText: /^\s*Simpan\s*$/ }).last().click(); }

/** Tambah with rows [{name, prov?, logo?}]; returns messages, url after, and visible inline errors. */
async function tambah(m: string, rows: Array<{ name: string; prov?: string; logo?: string | null }>, opts: { cancel?: boolean } = {}) {
  await openTambah(m);
  for (let i = 0; i < rows.length; i++) {
    if (i > 0) await addRow();
    const r = rows[i];
    if (m === 'kota' && r.prov) await pickProv(i, r.prov);
    await S.page.getByPlaceholder(PH[m]).nth(i).fill(r.name);
    if (m === 'pelayaran' && r.logo !== null) await setLogo(i, r.logo ?? LOGO_OK);
  }
  const typed = await S.page.getByPlaceholder(PH[m]).evaluateAll((els) => els.map((e) => `${(e as HTMLInputElement).value.length}ch maxlength=${e.getAttribute('maxlength')}: ${(e as HTMLInputElement).value.slice(0, 60)}`));
  const preMsgs = await msgs(S.page, 1200);
  if (opts.cancel) { await S.page.locator('button:not(aside *):not(header *)').filter({ hasText: /^\s*Batal\s*$/ }).last().click(); await settle(S.page, 1500); return { typed, cancelled: true, after: new URL(S.page.url()).pathname }; }
  await simpan();
  const m2 = await msgs(S.page, 4500);
  return { typed, preMsgs, msgs: m2, after: new URL(S.page.url()).pathname };
}

async function findRow(m: string, name: string): Promise<Locator> {
  await gotoList(m);
  const inp = await openFilter(m); await inp.fill(name);
  await jsClick(S.page.locator('button:not(aside *)').filter({ hasText: /^\s*Terapkan\s*$/ }).first());
  await settle(S.page, 1500);
  const row = S.page.locator('table tbody tr').filter({ hasText: name }).first();
  const txt = (await row.textContent({ timeout: 5000 }).catch(() => '')) ?? '';
  if (!isQa(txt)) throw new Error(`row "${name}" not found or not QA (safety stop)`);
  return row;
}
async function dialog(): Promise<Locator> {
  const role = S.page.locator('[role=dialog]:visible, [role=alertdialog]:visible');
  if (await role.count()) return role.last();
  await S.page.evaluate(() => {
    document.querySelectorAll('[data-qa-dlg]').forEach((e) => e.removeAttribute('data-qa-dlg'));
    const b = [...document.querySelectorAll('button')].filter((x) => /^\s*Batal\s*$/.test(x.textContent ?? '') && (x as HTMLElement).offsetParent !== null && !x.closest('aside')).pop();
    if (!b) return;
    let p: HTMLElement | null = b.parentElement;
    while (p && p.parentElement && p.getBoundingClientRect().height < 110) p = p.parentElement;
    p?.setAttribute('data-qa-dlg', '1');
  });
  return S.page.locator('[data-qa-dlg]').last();
}
async function setStatus(dlg: Locator, target: 'Aktif' | 'Tidak Aktif') {
  const sel = dlg.locator('select').filter({ has: S.page.locator('option', { hasText: 'Tidak Aktif' }) }).first();
  if (await sel.count()) { await sel.selectOption({ label: target }); return; }
  await dlg.locator('button').filter({ hasText: /^\s*(Aktif|Tidak Aktif|Pilih Status)\s*$/ }).first().click(); await S.page.waitForTimeout(600);
  await S.page.locator('[role=option]:visible, li:visible, button:visible, div:visible').filter({ hasText: new RegExp(`^\\s*${target}\\s*$`) }).last().click(); await S.page.waitForTimeout(400);
}
async function edit(m: string, name: string, ch: { newName?: string; status?: 'Aktif' | 'Tidak Aktif'; prov?: string; logo?: string; cancel?: boolean }) {
  const row = await findRow(m, name);
  const btn = row.locator('button').filter({ hasText: /Edit/i }).first();
  await ((await btn.count()) ? btn : row.locator('button[aria-label*=Edit i], button[title*=Edit i]').first()).click();
  await S.page.waitForTimeout(1300);
  const pre = await msgs(S.page, 1000);
  const lanjut = S.page.locator('button:visible').filter({ hasText: /^\s*Lanjutkan\s*$/ }).first();
  const inUsePopup = (await lanjut.count()) > 0;
  if (inUsePopup) { await lanjut.click(); await S.page.waitForTimeout(900); }
  const dlg = await dialog();
  const fields = await dlg.evaluate((el) => [...el.querySelectorAll('label')].map((l) => (l.textContent ?? '').trim())).catch(() => []);
  if (ch.newName !== undefined) { const i = dlg.getByPlaceholder(PH[m]).first(); await ((await i.count()) ? i : dlg.locator('input[type=text]:visible').first()).fill(ch.newName); }
  if (ch.prov) {
    await dlg.locator('button').filter({ hasNotText: /Simpan|Batal|Aktif|Pilih Status/ }).first().click(); await S.page.waitForTimeout(700);
    const cari = S.page.locator("input[placeholder^='Cari']:visible").last(); if (await cari.count()) { await cari.fill(ch.prov); await S.page.waitForTimeout(900); }
    await S.page.locator(`text="${ch.prov}" >> visible=true`).last().click(); await S.page.waitForTimeout(500);
  }
  if (ch.status) await setStatus(dlg, ch.status);
  if (ch.logo) { await dlg.locator('input[type=file]').first().setInputFiles(ch.logo); await S.page.waitForTimeout(800); }
  if (ch.cancel) { await dlg.locator('button').filter({ hasText: /^\s*Batal\s*$/ }).last().click(); await S.page.waitForTimeout(800); return { pre, inUsePopup, fields, cancelled: true }; }
  await dlg.locator('button').filter({ hasText: /^\s*Simpan\s*$/ }).last().click();
  const m2 = await msgs(S.page, 4500);
  const stillOpen = await dialog().then((l) => l.isVisible()).catch(() => false);
  if (stillOpen) await S.page.keyboard.press('Escape').catch(() => undefined);
  return { pre, inUsePopup, fields, msgs: m2, dialogStillOpen: stillOpen };
}
async function hapus(m: string, name: string, cancel = false) {
  const row = await findRow(m, name);
  const btn = row.locator('button').filter({ hasText: /Hapus/i }).first();
  await ((await btn.count()) ? btn : row.locator('button[aria-label*=Hapus i], button[title*=Hapus i]').first()).click();
  await S.page.waitForTimeout(900);
  const text = (await (await dialog()).textContent().catch(() => '') ?? '').replace(/\s+/g, ' ').trim();
  if (cancel) { await S.page.locator('button:visible').filter({ hasText: /^\s*Batal\s*$/ }).last().click(); await S.page.waitForTimeout(800); return { text, cancelled: true }; }
  await S.page.locator('button:visible').filter({ hasText: /^\s*Hapus\s*$/ }).last().click();
  return { text, msgs: await msgs(S.page, 4000) };
}

// ---------------------------------------------------------------- A/B: list, paging, sort, filter
async function listCases(m: string) {
  await step(`${m}: A list awal`, async () => { await gotoList(m); return { info: await listInfo(S.page), headers: await S.page.evaluate(() => [...document.querySelectorAll('table th')].map((h) => (h.textContent ?? '').trim())), pageSizes: await S.page.locator('select:not(header select)').last().evaluate((e) => [...(e as HTMLSelectElement).options].map((o) => o.text)).catch(() => []) }; });
  for (const size of ['10', '50', '100']) {
    await step(`${m}: A tampilkan ${size}`, async () => { await gotoList(m); await S.page.locator('select:not(header select)').last().selectOption(size); await settle(S.page, 1500); return { info: await listInfo(S.page), rows: (await tableRows(S.page)).length }; });
  }
  await step(`${m}: A navigasi halaman`, async () => {
    await gotoList(m); await S.page.locator('select:not(header select)').last().selectOption('10'); await settle(S.page, 1500);
    const res: Record<string, unknown> = { start: await listInfo(S.page) };
    const pager = await S.page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => (b as HTMLElement).offsetParent && !b.closest('aside, header, table') && b.getBoundingClientRect().top > 300).map((b) => ({ t: (b.textContent ?? '').trim(), a: b.getAttribute('aria-label') ?? '', dis: (b as HTMLButtonElement).disabled })));
    res.pager = pager;
    const btns = S.page.locator('button:not(aside *):not(header *)').filter({ hasNotText: /\S/ });
    const n = await btns.count();
    // icon-only buttons at the bottom: first, prev, next, last (order as rendered)
    const icons: Locator[] = [];
    for (let i = 0; i < n; i++) { const b = btns.nth(i); const box = await b.boundingBox().catch(() => null); if (box && box.y > 300 && (await b.locator('svg').count())) icons.push(b); }
    const labels = ['first', 'prev', 'next', 'last'];
    const tail = icons.slice(-4);
    for (const [i, which] of [[2, 'next'], [3, 'last'], [1, 'prev'], [0, 'first']] as Array<[number, string]>) {
      if (!tail[i]) continue;
      await tail[i].click().catch(() => undefined); await settle(S.page, 1200);
      res[which] = await listInfo(S.page);
    }
    res.iconCount = icons.length; res.labels = labels;
    return res;
  });
  if (m === 'kota') {
    for (const col of ['Kota/Kab.', 'Provinsi']) {
      await step(`kota: A sort ${col}`, async () => {
        await gotoList(m);
        const before = (await tableRows(S.page)).slice(0, 3).map((r) => `${r[1]}|${r[2]}`);
        const th = S.page.locator('table th').filter({ hasText: col }).first();
        await th.click(); await settle(S.page, 1300); const asc = (await tableRows(S.page)).slice(0, 3).map((r) => `${r[1]}|${r[2]}`);
        await th.click(); await settle(S.page, 1300); const desc = (await tableRows(S.page)).slice(0, 3).map((r) => `${r[1]}|${r[2]}`);
        return { before, click1: asc, click2: desc };
      });
    }
  }
  const sample: Record<string, string> = { provinsi: 'Sulawesi', kota: 'Kolaka', kemasan: 'KAR', pelayaran: 'SAM' };
  await step(`${m}: B filter nama sebagian "${sample[m]}"`, () => applyFilter(m, sample[m]));
  await step(`${m}: B filter huruf kecil "${sample[m].toLowerCase()}"`, () => applyFilter(m, sample[m].toLowerCase()));
  await step(`${m}: B filter tanpa hasil`, () => applyFilter(m, 'zzqqxx'));
  await step(`${m}: B filter status Aktif`, () => applyFilter(m, '', 'Aktif'));
  await step(`${m}: B filter status Tidak Aktif`, () => applyFilter(m, '', 'Tidak Aktif'));
  if (m === 'kota') await step('kota: B filter provinsi Sulawesi Tenggara', () => applyFilter(m, '', undefined, 'Sulawesi Tenggara'));
  if (m === 'kota') await step('kota: B filter provinsi + nama "Kolaka"', () => applyFilter(m, 'Kolaka', undefined, 'Sulawesi Tenggara'));
  await step(`${m}: B reset filter`, async () => {
    await applyFilter(m, sample[m]);
    await jsClick(S.page.locator('button:not(aside *)').filter({ hasText: /^\s*Reset\s*$/ }).first()).catch(() => undefined); await settle(S.page, 1500);
    return { info: await listInfo(S.page), inputValue: await S.page.getByPlaceholder(FILTER_PH[m]).first().inputValue().catch(() => '(hidden)') };
  });
}

// ---------------------------------------------------------------- C/E/F: tambah, edit, hapus
async function crudCases(m: string, provA?: string, provB?: string) {
  const r = (name: string, prov = provA) => ({ name, prov });
  await step(`${m}: C tambah kosong`, () => tambah(m, [{ name: '', prov: provA, logo: null }]));
  await step(`${m}: C tambah hanya spasi`, () => tambah(m, [{ ...r('   '), logo: null }]));
  await step(`${m}: C tambah Batal`, () => tambah(m, [r(P('Batal'))], { cancel: true }));
  await step(`${m}: C cek API setelah Batal`, async () => (await qaRows(m)).filter((x) => x.name.includes('Batal')));
  await step(`${m}: C tambah A`, () => tambah(m, [r(P('A'))]));
  await step(`${m}: C tambah A lagi (duplikat)`, () => tambah(m, [r(P('A'))]));
  await step(`${m}: C tambah a huruf kecil (duplikat beda kapital)`, () => tambah(m, [r(P('a'))]));
  await step(`${m}: C tambah "  A  " spasi depan-belakang (duplikat)`, () => tambah(m, [r(`  ${P('A')}  `)]));
  await step(`${m}: C tambah 2 baris nama sama dalam 1 simpan`, () => tambah(m, [r(P('Kembar')), r(P('Kembar'))]));
  await step(`${m}: C tambah B + C multi baris`, () => tambah(m, [r(P('B')), r(P('C'), provB ?? provA)]));
  await step(`${m}: C tambah hanya angka`, () => tambah(m, [r(`${NAME_TAG} 12345`)]));
  await step(`${m}: C tambah nama 255 karakter`, () => tambah(m, [r(P('L').padEnd(255, 'x'))]));
  await step(`${m}: C tambah nama 256 karakter`, () => tambah(m, [r(P('M').padEnd(256, 'y'))]));
  if (m === 'kota' && provB) {
    await step('kota: C tambah nama A di provinsi lain (beda provinsi)', () => tambah(m, [r(P('A'), provB)]));
    await step('kota: C tambah tanpa provinsi', () => tambah(m, [{ name: P('TanpaProv') }]));
  }
  if (m === 'pelayaran') {
    await step('pelayaran: C tambah tanpa logo', () => tambah(m, [{ name: P('NoLogo'), logo: null }]));
    for (const f of ['logo.bmp', 'logo.gif', 'logo.pdf', 'logo-fake.png', 'logo-4mb-plus1.png', 'logo-5mb.png', 'logo-4mb-exact.png']) {
      await step(`pelayaran: C logo ${f}`, () => tambah(m, [{ name: P(`Logo ${f.replace(/\W/g, '')}`), logo: path.join(FILES, f) }]));
    }
  }
  await step(`${m}: C cek API`, () => qaRows(m));
  // ---- edit
  await step(`${m}: E edit Batal`, () => edit(m, P('B'), { newName: P('BBatal'), cancel: true }));
  await step(`${m}: E edit nama kosong`, () => edit(m, P('B'), { newName: '' }));
  await step(`${m}: E edit nama jadi nama A (duplikat)`, () => edit(m, P('B'), { newName: P('A') }));
  await step(`${m}: E edit nama jadi a kecil (duplikat beda kapital)`, () => edit(m, P('B'), { newName: P('a') }));
  await step(`${m}: E edit nama B → B2`, () => edit(m, P('B'), { newName: P('B2') }));
  await step(`${m}: E edit status C → Tidak Aktif`, () => edit(m, P('C'), { status: 'Tidak Aktif' }));
  await step(`${m}: E edit status C → Aktif lagi`, () => edit(m, P('C'), { status: 'Aktif' }));
  if (m === 'kota' && provB) await step('kota: E edit pindah provinsi B2', () => edit(m, P('B2'), { prov: provB }));
  if (m === 'pelayaran') {
    await step('pelayaran: E edit ganti logo valid', () => edit(m, P('B2'), { logo: LOGO_OK }));
    await step('pelayaran: E edit ganti logo .gif', () => edit(m, P('B2'), { logo: path.join(FILES, 'logo.gif') }));
    await step('pelayaran: E edit ganti logo 5MB', () => edit(m, P('B2'), { logo: path.join(FILES, 'logo-5mb.png') }));
  }
  await step(`${m}: E cek API setelah edit`, () => qaRows(m));
  // ---- hapus
  await step(`${m}: F hapus Batal`, () => hapus(m, P('C'), true));
  await step(`${m}: F cek masih ada`, async () => (await qaRows(m)).filter((x) => x.name === P('C')));
  await step(`${m}: F hapus C`, () => hapus(m, P('C')));
  await step(`${m}: F cek sudah hilang`, async () => (await qaRows(m)).filter((x) => x.name === P('C')));
}

// ---------------------------------------------------------------- D: import / template
async function importCases(m: string) {
  let tpl = '';
  await step(`${m}: D download template`, async () => {
    await openTambah(m);
    const respP = S.page.waitForResponse((r) => /\/master-import\/[^/]+\/template$/.test(new URL(r.url()).pathname), { timeout: 30_000 });
    await jsClick(S.page.locator('button:not(aside *), a:not(aside *)').filter({ hasText: /Download Template/ }).first());
    const resp = await respP;
    const body = await resp.body();
    tpl = path.join(DIR, `full-template-${m}.xlsx`); fs.writeFileSync(tpl, body);
    const toastAfter = await msgs(S.page, 1500);
    if (resp.status() >= 400) return { status: resp.status(), toastAfter, body: body.toString('utf8').slice(0, 300) };
    const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(tpl);
    const sheets = wb.worksheets.map((ws) => ({ name: ws.name, rows: ws.getSheetValues().slice(1, 6).map((r) => (Array.isArray(r) ? r.slice(1) : r)) }));
    return { status: resp.status(), contentType: resp.headers()['content-type'], bytes: body.length, toastAfter, file: path.basename(tpl), sheets };
  });
  if (!tpl) return;
  const make = async (name: string, rows: string[][]) => {
    const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(tpl);
    const ws = wb.worksheets[0];
    const hdr = ws.getRow(1).values as unknown[];
    const startRow = 3; // template: row 2 = header (No | Nama), data from row 3 (row 3 holds an example that we replace)
    for (let i = ws.rowCount; i >= startRow; i--) ws.spliceRows(i, 1);
    rows.forEach((r, i) => { const row = ws.getRow(startRow + i); row.getCell(1).value = i + 1; r.forEach((v, j) => { row.getCell(j + 2).value = v; }); row.commit(); });
    const f = path.join(DIR, `full-import-${m}-${name}.xlsx`); await wb.xlsx.writeFile(f); return { f, hdr };
  };
  const upload = async (file: string, commit: boolean) => {
    await openTambah(m);
    await S.page.locator('input[type=file][accept*=xls]').first().setInputFiles(file); await S.page.waitForTimeout(2500);
    const before = await msgs(S.page, 2500);
    const dlgText = (await (await dialog()).textContent().catch(() => '') ?? '').replace(/\s+/g, ' ').trim().slice(0, 600);
    const inputsAfter = await S.page.getByPlaceholder(PH[m]).evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value)).catch(() => []);
    let after: string[] = [];
    if (commit) {
      const btn = S.page.locator('button:visible').filter({ hasText: /^\s*(Simpan|Import|Lanjutkan|Proses|Konfirmasi)\s*$/ }).last();
      if (await btn.count()) { await btn.click(); after = await msgs(S.page, 4500); }
    }
    return { before, dialog: dlgText, formInputsAfterUpload: inputsAfter, after, url: new URL(S.page.url()).pathname };
  };
  const firstCol = (x: string) => [x];
  const valid = await make('valid', [firstCol(P('Imp1')), firstCol(P('Imp2'))]);
  await step(`${m}: D import file valid (2 baris)`, () => upload(valid.f, true));
  await step(`${m}: D cek API setelah import`, async () => (await qaRows(m)).filter((x) => x.name.includes('Imp')));
  const dup = await make('dup', [firstCol(P('Imp1')), firstCol(P('ImpX')), firstCol(P('ImpX'))]);
  await step(`${m}: D import duplikat (sudah ada + kembar di file)`, () => upload(dup.f, false));
  const empty = await make('kosong', [firstCol(''), firstCol(P('ImpY'))]);
  await step(`${m}: D import baris nama kosong`, () => upload(empty.f, false));
  const none = await make('tanpa-baris', []);
  await step(`${m}: D import file tanpa data`, () => upload(none.f, false));
  await step(`${m}: D import file bukan excel (png)`, async () => {
    await openTambah(m);
    const inp = S.page.locator('input[type=file][accept*=xls]').first();
    await inp.setInputFiles(LOGO_OK).catch((e) => undefined);
    return { msgs: await msgs(S.page, 3000) };
  });
  await step(`${m}: D cek API akhir import`, async () => (await qaRows(m)).filter((x) => x.name.includes('Imp')));
}

// ---------------------------------------------------------------- G: riwayat
async function riwayatCases(m: string) {
  for (const tab of ['Riwayat Perubahan', 'Riwayat Penghapusan']) {
    await step(`${m}: G ${tab} filter nama tag`, async () => {
      await S.page.goto(`/master/riwayat/${m}`, { waitUntil: 'domcontentloaded' }); await settle(S.page, 1800);
      await jsClick(S.page.locator('button:not(aside *)').filter({ hasText: new RegExp(`^\\s*${tab}\\s*$`) }).first()).catch(() => undefined); await settle(S.page, 1500);
      const all = await tableRows(S.page);
      let inp = S.page.locator('input[placeholder^="Masukkan Nama"]:visible').first();
      if (!(await inp.count())) { await jsClick(S.page.locator('button:not(aside *)').filter({ hasText: /^\s*Filter\s*$/ }).first()).catch(() => undefined); await S.page.waitForTimeout(600); inp = S.page.locator('input[placeholder^="Masukkan Nama"]:visible').first(); }
      await inp.fill(NAME_TAG).catch(() => undefined);
      const ter = S.page.locator('button:not(aside *)').filter({ hasText: /^\s*Terapkan\s*$/ }).first();
      await jsClick(ter).catch(() => inp.press('Enter'));
      await settle(S.page, 1500);
      const filtered = await tableRows(S.page);
      return { headers: await S.page.evaluate(() => [...document.querySelectorAll('table th')].map((h) => (h.textContent ?? '').trim())), allFirst: all.slice(0, 3), filtered: filtered.slice(0, 15), info: await listInfo(S.page) };
    });
  }
  await step(`${m}: G detail riwayat perubahan (klik baris pertama)`, async () => {
    await S.page.goto(`/master/riwayat/${m}`, { waitUntil: 'domcontentloaded' }); await settle(S.page, 1800);
    const row = S.page.locator('table tbody tr').filter({ hasText: NAME_TAG }).first();
    if (!(await row.count())) return 'tidak ada baris tag';
    const b = row.locator('button, a').first();
    if (await b.count()) await b.click(); else await row.click();
    await settle(S.page, 1500);
    return { url: new URL(S.page.url()).pathname, text: (await (await dialog()).textContent().catch(() => '') ?? '').replace(/\s+/g, ' ').slice(0, 800) };
  });
}

async function cleanup() {
  for (const m of ['kota', 'provinsi', 'kemasan', 'pelayaran']) {
    for (let guard = 0; guard < 40; guard++) {
      const rows = await qaRows(m);
      if (!rows.length) break;
      await step(`${m}: bersihkan ${rows[0].name.slice(0, 60)}`, () => hapus(m, rows[0].name.slice(0, 60)));
      if ((await qaRows(m)).some((x) => x.id === rows[0].id)) { log.push({ step: `${m}: hapus gagal, berhenti`, left: rows[0] }); save(); break; }
    }
  }
}

test('PHB-MASTER-FULL', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-FULL', { module: 'Spek PHB001-003: uji fitur lengkap (staging)', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.setTimeout(120 * 60_000);
  for (const f of ['logo-ok.png', 'logo.gif', 'logo-5mb.png']) if (!fs.existsSync(path.join(FILES, f))) block(info, `missing ${f}`);
  const s = await openV2Session(browser, 'platform_admin', { writes: true });
  if ('error' in s) block(info, s.error);
  S = s as V2Session;
  if (!S.loginOk) block(info, 'login failed');
  await settle(S.page, 1500);
  const pre: Record<string, unknown> = {};
  for (const m of ['provinsi', 'kota', 'kemasan', 'pelayaran']) pre[m] = await qaRows(m);
  log.push({ step: 'sisa data QA sebelum mulai', result: pre }); save();

  try {
    if (process.env.PHB_FULL_CLEAN_ONLY) return;
    if (ONLY.includes('provinsi')) { await listCases('provinsi'); await crudCases('provinsi'); await riwayatCases('provinsi'); }
    if (ONLY.includes('riwayatprov')) await riwayatCases('provinsi');
    if (ONLY.includes('small')) {
      await step('kemasan: C tambah A', () => tambah('kemasan', [{ name: P('A') }]));
      await step('kemasan: C tambah "  A  " spasi depan-belakang (duplikat)', async () => {
        await openTambah('kemasan'); await S.page.waitForTimeout(1500);
        const inp = S.page.getByPlaceholder(PH.kemasan).first(); await inp.waitFor({ timeout: 30_000 });
        await inp.fill(`  ${P('A')}  `);
        await simpan();
        return { msgs: await msgs(S.page, 4500), after: new URL(S.page.url()).pathname };
      });
      for (const m of ['kemasan', 'kota']) {
        await step(`${m}: G detail baris riwayat perubahan (panah)`, async () => {
          await S.page.goto(`/master/riwayat/${m}`, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(S.page, 2500);
          const row = S.page.locator('table tbody tr').filter({ hasText: /QATEST/ }).first();
          await row.waitFor({ timeout: 20_000 });
          const before = (await row.textContent() ?? '').replace(/\s+/g, ' ').trim();
          const n0 = await S.page.locator('table tbody tr').count();
          const chev = row.locator('button, svg').first();
          await jsClick(chev.locator('xpath=ancestor-or-self::*[self::button or self::td][1]')).catch(async () => { await row.click(); });
          await S.page.waitForTimeout(1500);
          const n1 = await S.page.locator('table tbody tr').count();
          const expanded = await S.page.evaluate(() => [...document.querySelectorAll('table tbody tr')].slice(0, 4).map((r) => (r.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 400)));
          return { before: before.slice(0, 200), rowsBefore: n0, rowsAfter: n1, expanded };
        });
      }
    }
    if (ONLY.includes('importkemasan')) await importCases('kemasan');
    if (ONLY.includes('importpelayaran')) await importCases('pelayaran');
    if (ONLY.includes('kota')) {
      // two QA provinces to host the QA cities
      await step('kota: siapkan 2 provinsi QA', () => tambah('provinsi', [{ name: P('ProvK1') }, { name: P('ProvK2') }]));
      await listCases('kota'); await crudCases('kota', P('ProvK1'), P('ProvK2')); await riwayatCases('kota');
    }
    if (ONLY.includes('kemasan')) { await listCases('kemasan'); await crudCases('kemasan'); await importCases('kemasan'); await riwayatCases('kemasan'); }
    if (ONLY.includes('pelayaran')) { await listCases('pelayaran'); await crudCases('pelayaran'); await importCases('pelayaran'); await riwayatCases('pelayaran'); }
  } finally {
    await cleanup();
    const left: Record<string, unknown> = {};
    for (const m of ['provinsi', 'kota', 'kemasan', 'pelayaran']) left[m] = await qaRows(m);
    save({ leftover: left, allWrites: S.writes.map((w) => `${w.method} ${w.path} ${w.status}`) });
    await S.close();
  }
  declareStatus(info, 'PASSED', 'discovery (writes on staging, QA data only)');
});
