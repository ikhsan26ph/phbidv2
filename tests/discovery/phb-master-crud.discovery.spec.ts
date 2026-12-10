import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getConfig } from '../../src/config/env';

/**
 * PHB-MASTER-CRUD (WRITES on STAGING; user approval 2026-11-30 "boleh semuanya, tapi gunakan data baru saja" /
 * "buat data baru ya"). Step 5 of the PHB001-003 spec check.
 * Only NEW records named `QA-TEST-<yyyymmddHHMM> ...` are created, edited and deleted; edit/delete refuse any row whose
 * text does not contain this run's tag. Migrated data is never touched. Everything created is deleted at the end.
 * Output: data/extracts/phb-master/crud.json + screenshots.
 */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
const OUT = path.join(DIR, process.env.PHB_CRUD_MODE ? `crud-${process.env.PHB_CRUD_MODE}.json` : 'crud.json');
const pad = (n: number) => String(n).padStart(2, '0');
const d = new Date();
const TAG = `QA-TEST-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}`;
/** The app strips '-' from master names (observed 2026-11-30: "QA-TEST-…" saved as "QATEST…"), so names use the stripped tag. */
const NAME_TAG = TAG.replace(/-/g, '');
/** Tags of earlier interrupted runs whose QA rows must also be cleaned up (comma list). */
const CLEAN_TAGS = [NAME_TAG, ...(process.env.PHB_CLEAN_TAGS ?? '').split(',').map((x) => x.trim()).filter(Boolean)];
const isQa = (txt: string) => CLEAN_TAGS.some((t) => txt.includes(t));
const LOGO = path.resolve(__dirname, '../../data/qa-logo.png');
const PLACEHOLDER: Record<string, RegExp> = { provinsi: /Masukkan Provinsi/i, kota: /Masukkan Kota$/i, kemasan: /Masukkan Nama Kemasan/i, pelayaran: /Masukkan Nama Pelayaran/i };
const API: Record<string, string> = { provinsi: 'provinces', kota: 'city', kemasan: 'kemasans', pelayaran: 'pelayarans' };

const log: Array<Record<string, unknown>> = [];
let S: V2Session;
const save = (extra: Record<string, unknown> = {}) => fs.writeFileSync(OUT, JSON.stringify({ tag: TAG, nameTag: TAG.replace(/-/g, ''), cleanTags: (process.env.PHB_CLEAN_TAGS ?? ''), at: new Date().toISOString(), ...extra, log }, null, 1));

async function messages(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out = new Set<string>();
    for (const el of document.querySelectorAll('[role=alert], [data-sonner-toast], [class*=toast], [class*=error], [class*=destructive], [class*=text-red], [class*=invalid], [id*=error], p, span')) {
      const t = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (!t || t.length > 200 || el.closest('aside, header, table')) continue;
      if (/berhasil|gagal|sudah|wajib|harus|tidak boleh|duplikat|exist|terdaftar|digunakan|error|kosong|maksimal|format|tidak valid|required|failed|success/i.test(t)) out.add(t);
    }
    return [...out].slice(0, 12);
  });
}

async function collectMsgs(page: Page, ms = 5000): Promise<string[]> {
  const all = new Set<string>(); const end = Date.now() + ms;
  while (Date.now() < end) { for (const m of await messages(page)) all.add(m); await page.waitForTimeout(300); }
  return [...all];
}

async function step<T>(name: string, fn: () => Promise<T>): Promise<T | undefined> {
  const page = S.page;
  const w0 = S.writes.length;
  const rec: Record<string, unknown> = { step: name };
  try {
    const r = await fn();
    if (r !== undefined) rec.result = r;
  } catch (e) { rec.error = String(e).slice(0, 300); }
  await page.waitForTimeout(800);
  rec.writes = S.writes.slice(w0).map((w) => ({ m: w.method, p: w.path, st: w.status, body: (w.body ?? '').slice(0, 300), resp: (w.response ?? '').slice(0, 400) }));
  rec.url = new URL(page.url()).pathname;
  log.push(rec); save();
  await page.screenshot({ path: path.join(DIR, `${process.env.PHB_CRUD_MODE ? `crud${process.env.PHB_CRUD_MODE}` : 'crud'}-${String(log.length).padStart(2, '0')}-${name.replace(/[^\w]+/g, '-').slice(0, 50)}.png`), fullPage: true }).catch(() => undefined);
  return rec.result as T | undefined;
}

async function apiList(entity: string, query = 'limit=999'): Promise<any[]> {
  const api = getConfig().apiBaseUrl.replace(/\/$/, '');
  return S.page.evaluate(async ({ u, auth }) => {
    const r = await fetch(u, { method: 'GET', headers: auth ? { Authorization: auth } : {} });
    const j = await r.json().catch(() => null);
    return Array.isArray(j?.data) ? j.data : [];
  }, { u: `${api}/${API[entity] ?? entity}?${query}`, auth: S.authHeader() });
}
async function qaRows(entity: string, query?: string) {
  return (await apiList(entity, query)).filter((x) => isQa(String(x.name ?? ''))).map((x) => ({ id: x.id, name: x.name, status: x.status, provinceId: x.provinceId, logoUrl: x.logoUrl }));
}

async function openTambah(m: string) {
  await S.page.goto(`/master/${m}/tambah`, { waitUntil: 'domcontentloaded' }); await settle(S.page, 2000);
}
async function fillName(m: string, i: number, v: string) {
  const inputs = S.page.getByPlaceholder(PLACEHOLDER[m]);
  await inputs.nth(i).fill(v);
}
async function addRow() {
  await S.page.locator('button:not(aside *)').filter({ hasText: /Tambah Baris Input/ }).first().click(); await S.page.waitForTimeout(700);
}
async function clickSimpan() {
  await S.page.locator('button:not(aside *):not(header *)').filter({ hasText: /^\s*Simpan\s*$/ }).last().click();
}
/** custom dropdown: click trigger, optionally search, return visible option texts, click `option` if given. */
async function customPick(trigger: Locator, option?: string, search?: string): Promise<unknown> {
  await trigger.click(); await S.page.waitForTimeout(800);
  const cari = S.page.locator("input[placeholder^='Cari']:visible").last();
  if (search && (await cari.count())) { await cari.fill(search); await S.page.waitForTimeout(1200); }
  const visibleOpts = await S.page.evaluate((tags) => {
    const leaf = [...document.querySelectorAll('body *')].filter((e) => e.children.length === 0 && (e as HTMLElement).offsetParent !== null && !e.closest('aside, header, table'));
    const role = [...document.querySelectorAll('[role=option]')].filter((e) => (e as HTMLElement).offsetParent !== null).map((e) => (e.textContent ?? '').trim());
    const tagged = leaf.map((e) => (e.textContent ?? '').trim()).filter((t) => tags.some((g: string) => t.includes(g)) && !/^Masukkan/.test(t));
    return { roleOptions: role.slice(0, 15), roleCount: role.length, taggedVisible: [...new Set(tagged)] };
  }, CLEAN_TAGS) as unknown as string[];
  if (option) await S.page.locator(`text="${option}" >> visible=true`).last().click();
  else await S.page.keyboard.press('Escape');
  await S.page.waitForTimeout(600);
  return visibleOpts;
}

async function findRow(m: string, name: string): Promise<Locator> {
  const page = S.page;
  await page.goto(`/master/${m}`, { waitUntil: 'domcontentloaded' }); await settle(page, 1500);
  const ph = m === 'kota' ? /Masukkan nama kota/i : PLACEHOLDER[m];
  let inp = page.getByPlaceholder(ph).first();
  if (!(await inp.isVisible().catch(() => false))) { await page.locator('button:not(aside *)').filter({ hasText: /^\s*Filter\s*$/ }).first().click(); await page.waitForTimeout(600); inp = page.getByPlaceholder(ph).first(); }
  await inp.fill(name); await inp.press('Enter'); await settle(page, 1500);
  const row = page.locator('table tbody tr').filter({ hasText: name }).first();
  const txt = (await row.textContent({ timeout: 5000 }).catch(() => '')) ?? '';
  if (!isQa(txt)) throw new Error(`row for "${name}" not found or not a QA row (safety stop)`);
  return row;
}
/** Modal without role=dialog: climb from the visible "Batal" button to the modal box and mark it. */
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
  if (await sel.count()) { await sel.selectOption({ label: target }); return 'native'; }
  const trig = dlg.locator('button').filter({ hasText: /^\s*(Aktif|Tidak Aktif|Pilih Status)\s*$/ }).first();
  await trig.click(); await S.page.waitForTimeout(600);
  await S.page.locator(`[role=option]:visible, li:visible, button:visible, div:visible`).filter({ hasText: new RegExp(`^\\s*${target}\\s*$`) }).last().click();
  await S.page.waitForTimeout(500);
  return 'custom';
}

async function editRow(m: string, name: string, change: { newName?: string; status?: 'Aktif' | 'Tidak Aktif' }) {
  const row = await findRow(m, name);
  const btn = row.locator('button[aria-label*=Edit i], button[title*=Edit i], button').filter({ hasText: /Edit/i }).first();
  const alt = row.locator('button[aria-label*=Edit i], button[title*=Edit i]').first();
  await ((await btn.count()) ? btn : alt).click(); await S.page.waitForTimeout(1200);
  const pre = await collectMsgs(S.page, 1200);
  const lanjut = S.page.locator('button:visible').filter({ hasText: /^\s*Lanjutkan\s*$/ }).first();
  if (await lanjut.count()) await lanjut.click().then(() => S.page.waitForTimeout(1000));
  const dlg = await dialog();
  const fields = await dlg.evaluate((el) => [...el.querySelectorAll('label')].map((l) => (l.textContent ?? '').trim())).catch(() => []);
  if (change.newName) {
    const byPh = dlg.getByPlaceholder(PLACEHOLDER[m]).first();
    const inp = (await byPh.count()) ? byPh : dlg.locator('input[type=text]:visible').filter({ hasNot: S.page.locator('[readonly]') }).first();
    await inp.fill(change.newName);
  }
  let statusKind;
  if (change.status) statusKind = await setStatus(dlg, change.status);
  await dlg.locator('button').filter({ hasText: /^\s*Simpan\s*$/ }).last().click();
  const msgs = await collectMsgs(S.page, 5000);
  return { pre, fields, statusKind, msgs };
}

async function deleteRow(m: string, name: string) {
  const row = await findRow(m, name);
  const btn = row.locator('button').filter({ hasText: /Hapus/i }).first();
  const alt = row.locator('button[aria-label*=Hapus i], button[title*=Hapus i]').first();
  await ((await btn.count()) ? btn : alt).click(); await S.page.waitForTimeout(1200);
  const dlg = await dialog();
  const text = (await dlg.innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300);
  const confirm = dlg.locator('button').filter({ hasNotText: /^\s*Batal\s*$/ }).last();
  await confirm.click();
  const msgs = await collectMsgs(S.page, 5000);
  return { dialog: text, msgs };
}

async function tambah(m: string, names: string[], opts: { prov?: string[]; logo?: boolean } = {}) {
  await openTambah(m);
  const extra: Record<string, unknown> = {};
  for (let i = 0; i < names.length; i++) {
    if (i > 0) await addRow();
    if (m === 'kota' && opts.prov?.[i]) {
      const trig = S.page.locator('button:not(aside *):not(header *)').filter({ hasText: /Pilih Provinsi/ }).first();
      extra[`provOptions${i}`] = await customPick(trig, opts.prov[i], opts.prov[i]);
    }
    if (names[i]) await fillName(m, i, names[i]);
    if (m === 'pelayaran' && opts.logo) {
      // the page also has the "Import Data" (.xlsx) file input: use only the logo inputs
      const logoInputs = S.page.locator('input[type=file]:not([accept*=xls]):not([accept*=sheet]):not([accept*=csv])');
      extra[`logoInputs${i}`] = await S.page.evaluate(() => [...document.querySelectorAll('input[type=file]')].map((e) => e.getAttribute('accept') ?? ''));
      await logoInputs.nth(i).setInputFiles(LOGO);
      await S.page.waitForTimeout(800);
    }
  }
  await clickSimpan();
  const msgs = await collectMsgs(S.page, 6000);
  return { ...extra, msgs, after: new URL(S.page.url()).pathname };
}

async function riwayat(m: string) {
  const res: Record<string, unknown> = {};
  for (const tab of ['Riwayat Perubahan', 'Riwayat Penghapusan']) {
    await S.page.goto(`/master/riwayat/${m}`, { waitUntil: 'domcontentloaded' }); await settle(S.page, 1500);
    await S.page.locator('button, [role=tab]').filter({ hasText: tab }).first().click().catch(() => undefined); await settle(S.page, 1500);
    res[tab] = await S.page.evaluate(() => [...document.querySelectorAll('table tbody tr')].map((r) => (r.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 15));
  }
  return res;
}

/** Verification run (2026-11-30): special characters, Riwayat Perubahan, inactive rows in shipper form dropdowns. New QA data only. */
async function extraChecks(browser: import('@playwright/test').Browser, P: (x: string) => string) {
  const SPECIAL = "Toli-Toli Kab. A'B (C)/D & E, F";
  // 1. special characters on Tambah (body shows what the client sends)
  for (const m of ['provinsi', 'kota', 'kemasan', 'pelayaran']) {
    await step(`${m}: tambah nama karakter khusus`, () => tambah(m, [P(`${m} ${SPECIAL}`)], { prov: m === 'kota' ? [P('Prov Aktif')] : undefined, logo: m === 'pelayaran' }));
    if (m === 'provinsi') {
      await step('provinsi: tambah Prov Aktif + Prov Nonaktif', () => tambah('provinsi', [P('Prov Aktif'), P('Prov Nonaktif')]));
      await step('provinsi: Prov Nonaktif → Tidak Aktif', () => editRow('provinsi', P('Prov Nonaktif'), { status: 'Tidak Aktif' }));
    }
  }
  await step('cek nama tersimpan', async () => { const r: Record<string, unknown> = {}; for (const m of ['provinsi', 'kota', 'kemasan', 'pelayaran']) r[m] = await qaRows(m); return r; });
  // 2. hyphen on Edit
  await step('kota: tambah Kota Aktif + Kota Nonaktif', () => tambah('kota', [P('Kota Aktif'), P('Kota Nonaktif')], { prov: [P('Prov Aktif'), P('Prov Aktif')] }));
  await step('kota: edit Kota Aktif → nama dengan tanda hubung', () => editRow('kota', P('Kota Aktif'), { newName: P('Kota Aktif Bau-Bau') }));
  await step('kota: Kota Nonaktif → Tidak Aktif', () => editRow('kota', P('Kota Nonaktif'), { status: 'Tidak Aktif' }));
  await step('cek nama/status kota', () => qaRows('kota'));
  // 3. Riwayat Perubahan right after edits (+ API calls of the riwayat page)
  for (const m of ['provinsi', 'kota']) {
    await step(`${m}: riwayat perubahan setelah edit`, async () => {
      const apis: string[] = [];
      const on = async (r: import('@playwright/test').Response) => { if (r.url().includes('/api/') && /riwayat|history|log|audit/i.test(r.url())) apis.push(`${r.status()} ${r.url().replace(/^https:\/\/[^/]+/, '')} ${(await r.text().catch(() => '')).slice(0, 300)}`); };
      S.page.on('response', on);
      const r = await riwayat(m);
      S.page.off('response', on);
      return { ...r, apis };
    });
  }
  // 4. Tambah Kota: inactive province offered?
  await step('kota: dropdown provinsi cari Prov Nonaktif', async () => { await openTambah('kota'); return customPick(S.page.locator('button:not(aside *):not(header *)').filter({ hasText: /Pilih Provinsi/ }).first(), undefined, P('Prov Nonaktif')); });
  await step('kota: dropdown provinsi cari Prov Aktif (kontrol)', async () => { await openTambah('kota'); return customPick(S.page.locator('button:not(aside *):not(header *)').filter({ hasText: /Pilih Provinsi/ }).first(), undefined, P('Prov Aktif')); });
  // 5. shipper forms: inactive province / city in dropdowns (read-only session)
  const sh = await openV2Session(browser, 'shipper_a');
  if (!('error' in sh)) {
    const page = sh.page;
    const res: Record<string, unknown> = {};
    for (const form of ['/order/buat', '/lelang/buat']) {
      await page.goto(form, { waitUntil: 'domcontentloaded' }); await settle(page, 3000);
      for (const [label, q] of [['Provinsi Asal', P('Prov Nonaktif')], ['Provinsi Asal', P('Prov Aktif')], ['Kota/Kab. Asal', P('Kota Nonaktif')], ['Kota/Kab. Asal', P('Kota Aktif')]] as Array<[string, string]>) {
        const box = page.locator('label', { hasText: label }).first().locator('xpath=..');
        const trig = box.locator('button, [role=combobox], input').first();
        let shown: unknown = 'trigger not found';
        if (await trig.count()) {
          await trig.click().catch(() => undefined); await page.waitForTimeout(800);
          const cari = page.locator("input[placeholder^='Cari']:visible").last();
          if (await cari.count()) await cari.fill(q); else await page.keyboard.type(q);
          await page.waitForTimeout(1500);
          shown = await page.evaluate((qq) => [...document.querySelectorAll('body *')].filter((e) => e.children.length === 0 && (e as HTMLElement).offsetParent !== null && (e.textContent ?? '').trim() === qq && e.tagName !== 'INPUT').length, q);
          await page.keyboard.press('Escape'); await page.waitForTimeout(400);
          await page.goto(form, { waitUntil: 'domcontentloaded' }); await settle(page, 2000);
        }
        res[`${form} | ${label} | ${q.replace(/^\S+ /, '')}`] = shown;
      }
      await page.screenshot({ path: path.join(DIR, `crud-extra-shipper${form.replace(/\//g, '_')}.png`), fullPage: true }).catch(() => undefined);
    }
    log.push({ step: 'shipper: opsi nonaktif di dropdown form (jumlah elemen tampil dengan nama persis)', result: res, writes: [] }); save();
    await sh.close();
  }
  // cleanup
  for (const m of ['kota', 'provinsi', 'kemasan', 'pelayaran']) {
    for (let g = 0; g < 10; g++) {
      const rows = await qaRows(m); if (!rows.length) break;
      await step(`${m}: hapus ${rows[0].name}`, () => deleteRow(m, rows[0].name));
      if ((await qaRows(m)).some((r) => r.id === rows[0].id)) { log.push({ step: `${m}: hapus gagal`, writes: [] }); break; }
    }
  }
  const left: Record<string, unknown> = {};
  for (const m of ['provinsi', 'kota', 'kemasan', 'pelayaran']) left[m] = await qaRows(m);
  save({ leftover: left });
  await S.close();
}

/** Verification run 2 (2026-11-30): special characters on Edit, Riwayat Perubahan UI, Kota dropdown in shipper Order form after picking a province. */
async function extra2(browser: import('@playwright/test').Browser, P: (x: string) => string) {
  const SPECIAL = "Kab. Bau-Bau (A/B)";
  await step('provinsi: tambah Prov Aktif', () => tambah('provinsi', [P('Prov Aktif')]));
  await step('kota: tambah Kota Aktif + Kota Nonaktif + Kota Edit', () => tambah('kota', [P('Kota Aktif'), P('Kota Nonaktif'), P('Kota Edit')], { prov: [P('Prov Aktif'), P('Prov Aktif'), P('Prov Aktif')] }));
  await step('kota: Kota Nonaktif → Tidak Aktif', () => editRow('kota', P('Kota Nonaktif'), { status: 'Tidak Aktif' }));
  await step('kemasan: tambah Kemasan Edit', () => tambah('kemasan', [P('Kemasan Edit')]));
  await step('pelayaran: tambah Pelayaran Edit', () => tambah('pelayaran', [P('Pelayaran Edit')], { logo: true }));
  await step('provinsi: tambah Prov Edit', () => tambah('provinsi', [P('Prov Edit')]));
  await step('provinsi: edit nama karakter khusus', () => editRow('provinsi', P('Prov Edit'), { newName: P(`Prov Edit ${SPECIAL}`) }));
  await step('kota: edit nama karakter khusus', () => editRow('kota', P('Kota Edit'), { newName: P(`Kota Edit ${SPECIAL}`) }));
  await step('kemasan: edit nama karakter khusus', () => editRow('kemasan', P('Kemasan Edit'), { newName: P(`Kemasan Edit ${SPECIAL}`) }));
  await step('pelayaran: edit nama karakter khusus', () => editRow('pelayaran', P('Pelayaran Edit'), { newName: P(`Pelayaran Edit ${SPECIAL}`) }));
  await step('cek nama tersimpan setelah edit', async () => { const r: Record<string, unknown> = {}; for (const m of ['provinsi', 'kota', 'kemasan', 'pelayaran']) r[m] = await qaRows(m); return r; });
  // Riwayat Perubahan UI (wait longer, screenshot each)
  for (const m of ['provinsi', 'kota', 'kemasan', 'pelayaran']) {
    await step(`${m}: riwayat perubahan (UI, tunggu 6 detik)`, async () => {
      let api = '';
      const on = async (r: import('@playwright/test').Response) => { if (/audit\/master\/.+\/changes/.test(r.url())) api = (await r.text().catch(() => '')).slice(0, 1500); };
      S.page.on('response', on);
      await S.page.goto(`/master/riwayat/${m}`, { waitUntil: 'domcontentloaded' }); await settle(S.page, 6000);
      S.page.off('response', on);
      const ui = await S.page.evaluate(() => ((document.querySelector('main') ?? document.body) as HTMLElement).innerText.split('\n').map((x) => x.trim()).filter((x) => /QATEST|Belum ada|Nama|Total Perubahan/.test(x)).slice(0, 20));
      await S.page.screenshot({ path: path.join(DIR, `crudx2-riwayat-${m}.png`), fullPage: true }).catch(() => undefined);
      let items: unknown;
      try { items = (JSON.parse(api).data.items as any[]).map((i) => `${i.entityLabel} | ${i.totalChanges}`).slice(0, 8); } catch { items = api.slice(0, 300); }
      return { ui, apiItems: items };
    });
  }
  // shipper order form: pick province first, then search cities
  const sh = await openV2Session(browser, 'shipper_a');
  if (!('error' in sh)) {
    const page = sh.page; const res: Record<string, unknown> = {};
    for (const form of ['/order/buat', '/lelang/buat']) {
      for (const q of [P('Kota Aktif'), P('Kota Nonaktif')]) {
        await page.goto(form, { waitUntil: 'domcontentloaded' }); await settle(page, 3000);
        const provBox = page.locator('label', { hasText: 'Provinsi Asal' }).first().locator('xpath=..');
        await provBox.locator('button, [role=combobox], input').first().click().catch(() => undefined); await page.waitForTimeout(800);
        const cari = page.locator("input[placeholder^='Cari']:visible").last();
        if (await cari.count()) await cari.fill(P('Prov Aktif')); else await page.keyboard.type(P('Prov Aktif'));
        await page.waitForTimeout(1200);
        await page.locator(`text="${P('Prov Aktif')}" >> visible=true`).last().click().catch(() => undefined); await page.waitForTimeout(1200);
        const kotaBox = page.locator('label', { hasText: 'Kota/Kab. Asal' }).first().locator('xpath=..');
        const kt = kotaBox.locator('button, [role=combobox], input').first();
        const disabled = await kt.isDisabled().catch(() => null);
        await kt.click().catch(() => undefined); await page.waitForTimeout(800);
        const cari2 = page.locator("input[placeholder^='Cari']:visible").last();
        if (await cari2.count()) await cari2.fill(q); else await page.keyboard.type(q);
        await page.waitForTimeout(1500);
        const opts = await page.evaluate(() => [...document.querySelectorAll('[role=option], [cmdk-item]')].filter((e) => (e as HTMLElement).offsetParent !== null).map((e) => (e.textContent ?? '').trim()).slice(0, 10));
        const exact = await page.evaluate((qq) => [...document.querySelectorAll('body *')].filter((e) => e.children.length === 0 && (e as HTMLElement).offsetParent !== null && (e.textContent ?? '').trim() === qq && e.tagName !== 'INPUT').length, q);
        await page.screenshot({ path: path.join(DIR, `crudx2-shipper${form.replace(/\//g, '_')}-${q.endsWith('Nonaktif') ? 'nonaktif' : 'aktif'}.png`), fullPage: false }).catch(() => undefined);
        res[`${form} | ${q.replace(/^\S+ /, '')}`] = { kotaTriggerDisabled: disabled, options: opts, exactVisible: exact };
      }
    }
    log.push({ step: 'shipper: dropdown Kota Asal setelah pilih Prov Aktif', result: res, writes: [] }); save();
    await sh.close();
  }
  for (const m of ['kota', 'provinsi', 'kemasan', 'pelayaran']) {
    for (let g = 0; g < 10; g++) {
      const rows = await qaRows(m); if (!rows.length) break;
      await step(`${m}: hapus ${rows[0].name}`, () => deleteRow(m, rows[0].name));
      if ((await qaRows(m)).some((r) => r.id === rows[0].id)) { log.push({ step: `${m}: hapus gagal`, writes: [] }); break; }
    }
  }
  const left: Record<string, unknown> = {};
  for (const m of ['provinsi', 'kota', 'kemasan', 'pelayaran']) left[m] = await qaRows(m);
  save({ leftover: left });
  await S.close();
}

/** Step 6 (2026-11-30): non-admin roles vs master Provinsi/Kota/Kemasan/Pelayaran — menu, direct URL, API GET, and a
 * create attempt through the UI only when the Tambah form is reachable (new QA data; deleted by admin afterwards). */
async function nonAdmin(browser: import('@playwright/test').Browser, P: (x: string) => string) {
  const admin = S;
  const api = getConfig().apiBaseUrl.replace(/\/$/, '');
  for (const role of ['shipper_a', 'shipper_b', 'transporter'] as const) {
    const ss = await openV2Session(browser, role, { writes: true });
    if ('error' in ss) { log.push({ step: `${role}: login gagal`, result: ss.error, writes: [] }); save(); continue; }
    S = ss as V2Session; await settle(S.page, 2000);
    await step(`${role}: menu master`, async () => S.page.evaluate(() => [...document.querySelectorAll('aside a[href]')].map((a) => `${(a.textContent ?? '').trim()}|${new URL((a as HTMLAnchorElement).href).pathname}`).filter((x) => /master|vendor-portal\/master/i.test(x))));
    for (const m of ['provinsi', 'kota', 'kemasan', 'pelayaran']) {
      for (const u of [`/master/${m}`, `/master/${m}/tambah`, `/master/riwayat/${m}`]) {
        await step(`${role}: buka ${u}`, async () => {
          const apis: string[] = [];
          const on = (r: import('@playwright/test').Response) => { if (r.url().includes('/api/') && !/notifications|auth\/|system\/status|setting\/site|organization/.test(r.url())) apis.push(`${r.request().method()} ${r.status()} ${r.url().replace(/^https:\/\/[^/]+/, '').slice(0, 90)}`); };
          S.page.on('response', on);
          await S.page.goto(u, { waitUntil: 'domcontentloaded' }); await settle(S.page, 2500);
          S.page.off('response', on);
          return S.page.evaluate((a) => {
            const main = (document.querySelector('main') ?? document.body) as HTMLElement;
            const lines = main.innerText.split('\n').map((x) => x.trim()).filter(Boolean);
            const i = lines.findIndex((l) => /Halaman|Master|Riwayat|Tambah|akses|Oops|403|404|Tidak/i.test(l) && !/^Master (Waktu|Barang|Consignee|Sopir|Armada)/.test(l));
            return { final: location.pathname, title: document.title, text: lines.slice(Math.max(0, i), i + 6), rows: document.querySelectorAll('table tbody tr').length, hasSimpan: [...document.querySelectorAll('button')].some((b) => /^\s*Simpan\s*$/.test(b.textContent ?? '')), apis: a };
          }, apis);
        });
      }
      // create attempt only if the Tambah form is reachable
      const last = log[log.length - 2]?.result as { hasSimpan?: boolean; final?: string } | undefined;
      if (last?.hasSimpan && last.final === `/master/${m}/tambah`) {
        await step(`${role}: COBA tambah ${m} lewat UI`, () => tambah(m, [P(`${role} ${m}`)], { prov: m === 'kota' ? ['Madura'] : undefined, logo: m === 'pelayaran' }));
      }
    }
    await step(`${role}: API GET dengan token sendiri`, async () => S.page.evaluate(async ({ api, auth }) => {
      const out: string[] = [];
      for (const p of ['provinces?limit=5', 'city?limit=5', 'kemasans?limit=5', 'pelayarans?limit=5', 'audit/master/provinsi/changes?page=1&pageSize=5', 'audit/master/kota/deletions?page=1&pageSize=5', 'audit/master/kemasan/changes?page=1&pageSize=5', 'audit/master/pelayaran/changes?page=1&pageSize=5']) {
        const r = await fetch(`${api}/${p}`, { method: 'GET', headers: auth ? { Authorization: auth } : {} });
        const t = await r.text(); let n: unknown; try { const j = JSON.parse(t); n = j?.meta?.totalData ?? j?.data?.items?.length ?? (Array.isArray(j?.data) ? j.data.length : undefined); } catch { /* */ }
        out.push(`${r.status} ${p} total=${n} ${r.status >= 400 ? t.slice(0, 100) : ''}`);
      }
      return out;
    }, { api, auth: S.authHeader() }));
    await S.close();
  }
  S = admin;
  for (const m of ['kota', 'provinsi', 'kemasan', 'pelayaran']) {
    for (let g = 0; g < 10; g++) {
      const rows = await qaRows(m); if (!rows.length) break;
      await step(`admin: hapus ${rows[0].name}`, () => deleteRow(m, rows[0].name));
      if ((await qaRows(m)).some((r) => r.id === rows[0].id)) { log.push({ step: `${m}: hapus gagal`, writes: [] }); break; }
    }
  }
  const left: Record<string, unknown> = {};
  for (const m of ['provinsi', 'kota', 'kemasan', 'pelayaran']) left[m] = await qaRows(m);
  save({ leftover: left });
  await S.close();
}

test('PHB-MASTER-CRUD', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-CRUD', { module: 'Spek PHB001-003: CRUD data baru (staging)', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.setTimeout(60 * 60_000);
  if (!fs.existsSync(LOGO)) block(info, 'logo file missing');
  fs.mkdirSync(DIR, { recursive: true });
  const s = await openV2Session(browser, 'platform_admin', { writes: true });
  if ('error' in s) block(info, s.error);
  S = s as V2Session;
  if (!S.loginOk) block(info, 'login failed');
  await settle(S.page, 1500);
  const P = (x: string) => `${NAME_TAG} ${x}`;
  // leftovers of interrupted earlier runs: list them first (deleted in the cleanup phase at the end)
  const pre: Record<string, unknown> = {};
  for (const m of ['provinsi', 'kota', 'kemasan', 'pelayaran']) pre[m] = await qaRows(m);
  log.push({ step: 'sisa data QA sebelum mulai', result: pre, writes: [] }); save();

  if (process.env.PHB_CRUD_MODE === 'extra') { await extraChecks(browser, P); return; }
  if (process.env.PHB_CRUD_MODE === 'extra2') { await extra2(browser, P); return; }
  if (process.env.PHB_CRUD_MODE === 'nonadmin') { await nonAdmin(browser, P); return; }
  // ---------- PROVINSI ----------
  await step('provinsi: simpan kosong', () => tambah('provinsi', ['']));
  await step('provinsi: tambah A', () => tambah('provinsi', [P('Prov A')]));
  await step('provinsi: cek API setelah tambah A', () => qaRows('provinsi'));
  await step('provinsi: tambah A lagi (duplikat)', () => tambah('provinsi', [P('Prov A')]));
  await step('provinsi: tambah A huruf kecil (duplikat beda kapital)', () => tambah('provinsi', [P('prov a')]));
  await step('provinsi: tambah B + C (multi baris)', () => tambah('provinsi', [P('Prov B'), P('Prov C')]));
  await step('provinsi: cek API', () => qaRows('provinsi'));
  await step('provinsi: edit B → nama B2 + Tidak Aktif', () => editRow('provinsi', P('Prov B'), { newName: P('Prov B2'), status: 'Tidak Aktif' }));
  await step('provinsi: cek API setelah edit', () => qaRows('provinsi'));
  await step('provinsi: lookup status=true (B2 harus hilang)', () => qaRows('provinsi', 'status=true&limit=999'));

  // ---------- KOTA ----------
  await step('kota: simpan kosong', () => tambah('kota', ['']));
  await step('kota: tambah tanpa provinsi', () => tambah('kota', [P('Kota X')]));
  await step('kota: tambah A di Prov A (lihat opsi provinsi QA)', () => tambah('kota', [P('Kota A')], { prov: [P('Prov A')] }));
  await step('kota: dropdown provinsi menampilkan Prov B2 (Tidak Aktif)?', async () => {
    await openTambah('kota');
    const trig = S.page.locator('button:not(aside *):not(header *)').filter({ hasText: /Pilih Provinsi/ }).first();
    return customPick(trig, undefined, TAG);
  });
  await step('kota: tambah A lagi di Prov A (duplikat)', () => tambah('kota', [P('Kota A')], { prov: [P('Prov A')] }));
  await step('kota: tambah B + C multi baris (Prov A, Prov C)', () => tambah('kota', [P('Kota B'), P('Kota C')], { prov: [P('Prov A'), P('Prov C')] }));
  await step('kota: cek API', () => qaRows('kota'));
  await step('kota: edit B → Tidak Aktif', () => editRow('kota', P('Kota B'), { status: 'Tidak Aktif' }));
  await step('kota: cek API setelah edit', () => qaRows('kota'));
  await step('kota: lookup form lelang status=true (Kota B harus hilang)', () => qaRows('kota', 'status=true&limit=999'));
  await step('kota: lookup form order (tanpa filter status)', () => qaRows('kota', 'limit=999'));
  await step('provinsi: hapus Prov C yang masih punya Kota C', () => deleteRow('provinsi', P('Prov C')));
  await step('kota: cek API setelah Prov C dihapus', () => qaRows('kota'));

  // ---------- KEMASAN ----------
  await step('kemasan: simpan kosong', () => tambah('kemasan', ['']));
  await step('kemasan: tambah A', () => tambah('kemasan', [P('Kemasan A')]));
  await step('kemasan: tambah A lagi (duplikat)', () => tambah('kemasan', [P('Kemasan A')]));
  await step('kemasan: tambah B + C multi baris', () => tambah('kemasan', [P('Kemasan B'), P('Kemasan C')]));
  await step('kemasan: cek API', () => qaRows('kemasan'));
  await step('kemasan: edit B → nama B2 + Tidak Aktif', () => editRow('kemasan', P('Kemasan B'), { newName: P('Kemasan B2'), status: 'Tidak Aktif' }));
  await step('kemasan: cek API setelah edit', () => qaRows('kemasan'));
  await step('kemasan: lookup Master Barang status=true (B2 harus hilang)', () => qaRows('kemasan', 'status=true&limit=1000'));

  // ---------- PELAYARAN ----------
  await step('pelayaran: simpan kosong', () => tambah('pelayaran', ['']));
  await step('pelayaran: tambah tanpa logo', () => tambah('pelayaran', [P('Pelayaran X')]));
  await step('pelayaran: tambah A dengan logo', () => tambah('pelayaran', [P('Pelayaran A')], { logo: true }));
  await step('pelayaran: tambah A lagi (duplikat)', () => tambah('pelayaran', [P('Pelayaran A')], { logo: true }));
  await step('pelayaran: tambah B + C multi baris', () => tambah('pelayaran', [P('Pelayaran B'), P('Pelayaran C')], { logo: true }));
  await step('pelayaran: cek API', () => qaRows('pelayaran'));
  await step('pelayaran: edit B → Tidak Aktif (tanpa ganti logo)', () => editRow('pelayaran', P('Pelayaran B'), { status: 'Tidak Aktif' }));
  await step('pelayaran: edit C → nama C2 (tanpa ganti logo)', () => editRow('pelayaran', P('Pelayaran C'), { newName: P('Pelayaran C2') }));
  await step('pelayaran: cek API setelah edit', () => qaRows('pelayaran'));

  // ---------- RIWAYAT ----------
  for (const m of ['provinsi', 'kota', 'kemasan', 'pelayaran']) await step(`${m}: riwayat sebelum hapus`, () => riwayat(m));

  // ---------- HAPUS SEMUA DATA QA ----------
  for (const m of ['kota', 'provinsi', 'kemasan', 'pelayaran']) {
    for (let guard = 0; guard < 10; guard++) {
      const rows = await qaRows(m);
      if (!rows.length) break;
      await step(`${m}: hapus ${rows[0].name}`, () => deleteRow(m, rows[0].name));
      const after = await qaRows(m);
      if (after.some((r) => r.id === rows[0].id)) { log.push({ step: `${m}: hapus gagal, berhenti`, left: after }); save(); break; }
    }
  }
  for (const m of ['provinsi', 'kota', 'kemasan', 'pelayaran']) await step(`${m}: riwayat setelah hapus`, () => riwayat(m));
  const left: Record<string, unknown> = {};
  for (const m of ['provinsi', 'kota', 'kemasan', 'pelayaran']) left[m] = await qaRows(m);
  save({ leftover: left, allWrites: S.writes.map((w) => `${w.method} ${w.path} ${w.status}`) });
  await S.close();
  declareStatus(info, 'PASSED', 'discovery (writes on staging, QA data only)');
});
