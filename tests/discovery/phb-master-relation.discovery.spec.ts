import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getConfig } from '../../src/config/env';

/**
 * PHB-MASTER-RELATION (WRITES on STAGING; user approval 2026-12-01 option 1a: new QATEST masters + new order/lelang that
 * use them, then try edit/hapus of the masters; the order/lelang and the masters they use may remain in staging).
 * Phase 1 admin: Provinsi R, Kota R-Asal + R-Tujuan, Kemasan R, Pelayaran R.
 * Phase 2 shipper_a: Barang (kemasan R), Lelang FTL (kota R), Order FTL (kota R + barang).
 * Phase 3 admin: rename / nonaktif / aktif lagi / hapus on each master; record messages + API results.
 * Phase 4: lelang + order detail after the rename (what name is shown).
 * Edits/deletes only touch rows whose name contains this run's tag. Output: relation.json + relation-*.png
 * PHB_REL_PHASE=all|setup|try (default all). PHB_REL_TAG reuses an earlier tag for the 'try' phase.
 */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
const LOGO = path.resolve(__dirname, '../../data/qa-files/logo-ok.png');
const pad = (n: number) => String(n).padStart(2, '0');
const d = new Date();
const TAG = process.env.PHB_REL_TAG ?? `QATEST${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}R`;
const PHASE = process.env.PHB_REL_PHASE ?? 'all';
const N = {
  prov: `${TAG} Prov`, asal: `${TAG} Kota Asal`, tujuan: `${TAG} Kota Tujuan`, kemasan: `${TAG} Kemasan`, pelayaran: `${TAG} Pelayaran`,
  provCtl: `${TAG} ProvKontrol`, kotaCtl: `${TAG} KotaKontrol`,
  sku: `${TAG}SKU`, barang: `${TAG} Barang`, pengirim: `${TAG} Pengirim`, penerima: `${TAG} Penerima`,
};
const OUT = path.join(DIR, `relation-${TAG}${PHASE === 'all' || PHASE === 'setup' ? '' : `-${PHASE}`}.json`);
const API: Record<string, string> = { provinsi: 'provinces', kota: 'city', kemasan: 'kemasans', pelayaran: 'pelayarans' };
const PH: Record<string, RegExp> = { provinsi: /^Masukkan Provinsi$/i, kota: /^Masukkan Kota$/i, kemasan: /^Masukkan Nama Kemasan$/i, pelayaran: /^Masukkan Nama Pelayaran$/i };
const FILTER_PH: Record<string, RegExp> = { provinsi: /Masukkan Provinsi/i, kota: /Masukkan nama kota/i, kemasan: /Masukkan Nama Kemasan/i, pelayaran: /Masukkan Nama Pelayaran/i };
const VENDOR = 'Saksa';
const ARMADA = 'QATEST CDD Box'; // QA's own armada (2026-11-25), kept Tidak Aktif; switched on only for the order step

const log: Array<Record<string, unknown>> = [];
const state: Record<string, unknown> = { tag: TAG };
const save = () => fs.writeFileSync(OUT, JSON.stringify({ ...state, at: new Date().toISOString(), log }, null, 1));
let A: V2Session; let SH: V2Session; let TR: V2Session | undefined;
const PEL_LELANG = process.env.PEL_LELANG ?? 'e87f8979-2852-5ad1-a6d5-7e2042c59c89';
const jsClick = (l: Locator) => l.evaluate((e) => (e as HTMLElement).click());

async function msgs(page: Page, ms = 4000): Promise<string[]> {
  const all = new Set<string>(); const end = Date.now() + ms;
  while (Date.now() < end) {
    for (const t of await page.evaluate(() => [...document.querySelectorAll('[role=alert], [data-sonner-toast], [class*=toast], [class*=error], [class*=text-red], p, span, h4')]
      .filter((e) => !e.closest('aside, header, table'))
      .map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim())
      .filter((t) => t && t.length < 240 && /berhasil|gagal|sudah|wajib|harus|tidak dapat|tidak bisa|digunakan|dipakai|error|hanya status|terkait|relasi/i.test(t)))) all.add(t);
    await page.waitForTimeout(300);
  }
  return [...all].slice(0, 15);
}
async function step<T>(s: V2Session, name: string, fn: () => Promise<T>): Promise<T | undefined> {
  const w0 = s.writes.length; const rec: Record<string, unknown> = { step: name, role: s.role };
  try { const r = await fn(); if (r !== undefined) rec.result = r; } catch (e) { rec.error = String(e).slice(0, 400); }
  await s.page.waitForTimeout(600);
  rec.writes = s.writes.slice(w0).filter((w) => !/client-error/.test(w.path)).map((w) => ({ m: w.method, p: w.path, st: w.status, body: (w.body ?? '').slice(0, 500), resp: (w.response ?? '').replace(/"stack":"[^"]*"/g, '"stack":"…"').slice(0, 500) }));
  rec.url = new URL(s.page.url()).pathname;
  log.push(rec); save();
  await s.page.screenshot({ path: path.join(DIR, `relation-${String(log.length).padStart(2, '0')}-${name.replace(/[^\w]+/g, '-').slice(0, 60)}.png`), fullPage: true }).catch(() => undefined);
  return rec.result as T | undefined;
}
async function apiGet(s: V2Session, p: string): Promise<any> {
  const api = getConfig().apiBaseUrl.replace(/\/$/, '');
  return s.page.evaluate(async ({ u, auth }) => {
    const r = await fetch(u, { method: 'GET', headers: auth ? { Authorization: auth } : {} });
    return { st: r.status, j: await r.json().catch(() => null) };
  }, { u: `${api}/${p}`, auth: s.authHeader() });
}
async function findMaster(m: string, name: string): Promise<any | undefined> {
  for (let pg = 1; pg <= 8; pg++) {
    const r = await apiGet(A, `${API[m]}?page=${pg}&limit=100`);
    const rows: any[] = r.j?.data ?? [];
    const hit = rows.find((x) => x.name === name); if (hit) return hit;
    if (rows.length < 100) break;
  }
  return undefined;
}

// ------------------------------------------------------------------ admin master helpers
async function pickIn(page: Page, trigger: Locator, option: string, search?: string) {
  await jsClick(trigger); await page.waitForTimeout(700);
  const cari = page.locator("input[placeholder^='Cari']:visible").last();
  if (search && (await cari.count())) { await cari.fill(search); await page.waitForTimeout(1200); }
  await jsClick(page.locator(`text="${option}" >> visible=true`).last()); await page.waitForTimeout(600);
}
async function tambahMaster(m: string, names: string[], prov?: string) {
  const page = A.page;
  await page.goto(`/master/${m}/tambah`, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2000);
  for (let i = 0; i < names.length; i++) {
    if (i > 0) { await jsClick(page.locator('button:not(aside *)').filter({ hasText: /Tambah Baris Input/ }).first()); await page.waitForTimeout(700); }
    if (m === 'kota' && prov) await pickIn(page, page.locator('button:not(aside *):not(header *)').filter({ hasText: /^\s*Pilih Provinsi\s*$/ }).first(), prov, prov);
    await page.getByPlaceholder(PH[m]).nth(i).fill(names[i]);
    if (m === 'pelayaran') await page.locator('input[type=file]:not([accept*=xls])').nth(i).setInputFiles(LOGO);
  }
  await jsClick(page.locator('button:not(aside *):not(header *)').filter({ hasText: /^\s*Simpan\s*$/ }).last());
  return { msgs: await msgs(page, 4500), after: new URL(page.url()).pathname };
}
async function openFilterAndFind(m: string, name: string): Promise<Locator> {
  const page = A.page;
  await page.goto(`/master/${m}`, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 1800);
  await page.locator('table tbody tr').first().waitFor({ timeout: 30_000 }).catch(() => undefined);
  const ter = page.locator('button:not(aside *)').filter({ hasText: /^\s*Terapkan\s*$/ }).first();
  if (!(await ter.isVisible().catch(() => false))) { await jsClick(page.locator('button:not(aside *)').filter({ hasText: /^\s*Filter\s*$/ }).first()); await page.waitForTimeout(800); }
  await page.getByPlaceholder(FILTER_PH[m]).first().fill(name);
  await jsClick(ter); await settle(page, 1800);
  const row = page.locator('table tbody tr').filter({ hasText: name }).first();
  const txt = (await row.textContent({ timeout: 8000 }).catch(() => '')) ?? '';
  const okTags = [TAG, ...(process.env.PHB_ALLOW_TAGS ?? '').split(',').filter((t) => t.startsWith('QATEST'))];
  if (!okTags.some((t) => txt.includes(t))) throw new Error(`row "${name}" not found or not this run's QA row (safety stop)`);
  return row;
}
async function dialog(page: Page): Promise<Locator> {
  const role = page.locator('[role=dialog]:visible, [role=alertdialog]:visible');
  if (await role.count()) return role.last();
  await page.evaluate(() => {
    document.querySelectorAll('[data-qa-dlg]').forEach((e) => e.removeAttribute('data-qa-dlg'));
    const b = [...document.querySelectorAll('button')].filter((x) => /^\s*Batal\s*$/.test(x.textContent ?? '') && (x as HTMLElement).offsetParent !== null && !x.closest('aside')).pop();
    if (!b) return;
    let p: HTMLElement | null = b.parentElement;
    while (p && p.parentElement && p.getBoundingClientRect().height < 110) p = p.parentElement;
    p?.setAttribute('data-qa-dlg', '1');
  });
  return page.locator('[data-qa-dlg]').last();
}
async function editMaster(m: string, name: string, ch: { newName?: string; status?: 'Aktif' | 'Tidak Aktif' }) {
  const page = A.page;
  const row = await openFilterAndFind(m, name);
  const btn = row.locator('button').filter({ hasText: /Edit/i }).first();
  await jsClick((await btn.count()) ? btn : row.locator('button[aria-label*=Edit i], button[title*=Edit i]').first());
  await page.waitForTimeout(1500);
  const popupText = (await (await dialog(page)).textContent().catch(() => '') ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const lanjut = page.locator('button:visible').filter({ hasText: /^\s*Lanjutkan\s*$/ }).first();
  const inUsePopup = (await lanjut.count()) > 0;
  if (inUsePopup) { await jsClick(lanjut); await page.waitForTimeout(1000); }
  const dlg = await dialog(page);
  const EDIT_PH: Record<string, RegExp> = { ...PH, kota: /^Masukkan (nama )?kota$/i };
  const nameInput = dlg.getByPlaceholder(EDIT_PH[m]).first();
  const nameState = await nameInput.evaluate((e) => ({ disabled: (e as HTMLInputElement).disabled, readOnly: (e as HTMLInputElement).readOnly, value: (e as HTMLInputElement).value })).catch(() => null);
  if (ch.newName !== undefined) await nameInput.fill(ch.newName).catch(() => undefined);
  if (ch.status) {
    const sel = dlg.locator('select').filter({ has: page.locator('option', { hasText: 'Tidak Aktif' }) }).first();
    if (await sel.count()) await sel.selectOption({ label: ch.status });
    else {
      await jsClick(dlg.locator('button').filter({ hasText: /^\s*(Aktif|Tidak Aktif|Pilih Status)\s*$/ }).first()); await page.waitForTimeout(600);
      await jsClick(page.locator('[role=option]:visible, li:visible').filter({ hasText: new RegExp(`^\\s*${ch.status}\\s*$`) }).last()); await page.waitForTimeout(400);
    }
  }
  await jsClick(dlg.locator('button').filter({ hasText: /^\s*Simpan\s*$/ }).last());
  const m2 = await msgs(page, 5000);
  const open = await page.locator('[data-qa-dlg]:visible, [role=dialog]:visible').count().catch(() => 0);
  if (open) { await page.keyboard.press('Escape').catch(() => undefined); await page.waitForTimeout(500); const ya = page.locator('button:visible').filter({ hasText: /^\s*Ya\s*$/ }).first(); if (await ya.count()) await jsClick(ya); }
  return { popupText, inUsePopup, nameState, msgs: m2, dialogStillOpen: open > 0 };
}
async function hapusMaster(m: string, name: string) {
  const page = A.page;
  const row = await openFilterAndFind(m, name);
  const btn = row.locator('button').filter({ hasText: /Hapus/i }).first();
  await jsClick((await btn.count()) ? btn : row.locator('button[aria-label*=Hapus i], button[title*=Hapus i]').first());
  await page.waitForTimeout(1000);
  const text = (await (await dialog(page)).textContent().catch(() => '') ?? '').replace(/\s+/g, ' ').trim();
  await jsClick(page.locator('button:visible').filter({ hasText: /^\s*Hapus\s*$/ }).last());
  return { confirmText: text, msgs: await msgs(page, 4500) };
}

// ------------------------------------------------------------------ shipper helpers
async function pick(page: Page, trigger: string, option: string, search?: string, nth = 0) {
  await jsClick(page.getByRole('button', { name: trigger, exact: true }).nth(nth)); await page.waitForTimeout(700);
  if (search) { const c = page.locator("input[placeholder^='Cari']:visible").last(); if (await c.count()) { await c.pressSequentially(search, { delay: 25 }); await page.waitForTimeout(1300); } }
  await jsClick(page.locator(`text="${option}" >> visible=true`).last()); await page.waitForTimeout(700);
}
async function fillParties(page: Page) {
  await page.locator("input[placeholder='Masukkan Nama Pengirim']").fill(N.pengirim);
  await pick(page, 'Pilih Provinsi', N.prov, TAG, 0);
  await pick(page, 'Pilih Kota/Kab.', N.asal, TAG, 0);
  await page.locator("textarea[placeholder='Masukkan Alamat Asal']").fill('Jl. QA Test relasi (data uji)');
  await page.locator("input[placeholder='Masukkan PIC Pengirim']").fill('QA PIC');
  await page.locator("input[placeholder='Masukkan No. WhatsApp PIC']").nth(0).fill('081200000001');
  await page.locator("input[placeholder='Masukkan Nama Penerima']").fill(N.penerima);
  await pick(page, 'Pilih Provinsi', N.prov, TAG, 0);
  await pick(page, 'Pilih Kota/Kab.', N.tujuan, TAG, 0);
  await page.locator("textarea[placeholder='Masukkan Alamat Tujuan']").fill('Jl. QA Test relasi 2 (data uji)');
  await page.locator("input[placeholder='Masukkan PIC Penerima']").fill('QA PIC 2');
  await page.locator("input[placeholder='Masukkan No. WhatsApp PIC']").nth(1).fill('081200000002');
}
async function confirmIfAsked(page: Page, ms = 5000): Promise<string | undefined> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const title = await page.evaluate(() => {
      const el = [...document.querySelectorAll('h1,h2,h3,h4,p,div')].find((e) => /^(Anda yakin|Apakah Anda yakin|Konfirmasi|Simpan)/i.test((e.textContent ?? '').trim()) && (e as HTMLElement).offsetParent !== null && e.children.length === 0 && !e.closest('button'));
      return el ? (el.textContent ?? '').trim().slice(0, 120) : null;
    });
    if (title) {
      const modal = page.locator('div', { hasText: title }).filter({ has: page.getByRole('button', { name: /^(Batal|Tidak)$/ }) }).last();
      const btn = modal.getByRole('button').filter({ hasNotText: /^\s*(Batal|Tidak)\s*$/ }).last();
      if (await btn.count()) { await jsClick(btn); await page.waitForTimeout(1000); return title; }
    }
    await page.waitForTimeout(250);
  }
  return undefined;
}

async function createBarang() {
  const page = SH.page;
  await page.goto('/master/barang/tambah', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
  await page.locator("input[placeholder='Masukkan Kode SKU']").fill(N.sku);
  await page.locator("input[placeholder='Masukkan Nama Barang']").fill(N.barang);
  await pickIn(page, page.getByRole('button', { name: 'Pilih Kemasan', exact: true }).first(), N.kemasan, TAG);
  const zeros = page.locator("input[placeholder='0']");
  const nz = await zeros.count();
  const vals = ['10', '100', '50', '40', '1000000'];
  for (let i = 0; i < Math.min(nz, vals.length); i++) await zeros.nth(i).fill(vals[i]);
  await jsClick(page.locator('button:not(aside *):not(header *)').filter({ hasText: /^\s*Simpan\s*$/ }).last());
  return { zeroInputs: nz, msgs: await msgs(page, 4500), after: new URL(page.url()).pathname };
}

async function createLelang() {
  const page = SH.page;
  await page.goto('/lelang/buat', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
  await jsClick(page.getByText('FTL', { exact: true }).first()); await page.waitForTimeout(800);
  await jsClick(page.locator('button:not(aside *)').filter({ hasText: /^\s*Pilih Durasi Lelang\s*$/ }).first()); await page.waitForTimeout(600);
  await jsClick(page.locator('text="1 Hari" >> visible=true').last()); await page.waitForTimeout(500);
  const pk = page.locator('text="DD/MM/YYYY hh:mm" >> visible=true');
  for (let i = 0; i < 3 && (await pk.count()); i++) {
    await pk.first().click({ force: true }); await page.waitForTimeout(800);
    await page.locator('text="28" >> visible=true').first().click().catch(() => undefined); await page.waitForTimeout(300);
    await page.locator('text="08" >> visible=true').first().click().catch(() => undefined); await page.waitForTimeout(300);
    await page.getByText('Informasi Umum', { exact: true }).last().click().catch(() => undefined); await page.waitForTimeout(300);
  }
  await jsClick(page.locator('button:not(aside *)').filter({ hasText: /^\s*Pilih Jenis Armada\s*$/ }).first()); await page.waitForTimeout(700);
  await page.locator('text="CDD Box" >> visible=true').last().click(); await page.waitForTimeout(500);
  await page.keyboard.press('Escape').catch(() => undefined);
  await page.locator("textarea[placeholder='Masukkan Deskripsi Barang']").fill(`${TAG} lelang uji relasi master (data uji)`);
  await fillParties(page);
  const dates = await page.evaluate(() => [...document.querySelectorAll('button, div, span')].filter((e) => (e as HTMLElement).offsetParent && e.children.length === 0 && /\d{2}\/\d{2}\/\d{4}/.test(e.textContent ?? '')).map((e) => (e.textContent ?? '').trim()).slice(0, 6));
  await jsClick(page.getByRole('button', { name: 'Selanjutnya', exact: true })); await settle(page, 2500);
  const step1Errors = await page.evaluate(() => [...document.querySelectorAll('p, span')].filter((e) => (e as HTMLElement).offsetParent).map((e) => (e.textContent ?? '').trim()).filter((t) => /harus|wajib|minimal/i.test(t) && t.length < 120));
  if (step1Errors.length) return { dates, step1Errors };
  const search = page.locator("input[placeholder='Cari nama vendor']").first();
  await search.fill(VENDOR); await page.waitForTimeout(1500);
  const vendorCards = await page.locator('label, div').filter({ hasText: new RegExp(VENDOR, 'i') }).locator('input[type=checkbox]').count();
  if (vendorCards) await page.locator('label, div').filter({ hasText: new RegExp(VENDOR, 'i') }).locator('input[type=checkbox]').first().check({ force: true });
  else { await search.fill(''); await page.waitForTimeout(1200); await page.locator('input[type=checkbox]:visible').nth(1).check({ force: true }); }
  const invited = await page.evaluate(() => /(\d+) vendor diundang/.exec(document.body.innerText)?.[0] ?? '');
  await jsClick(page.locator('button:not(aside *)').filter({ hasText: /^\s*Simpan\s*$/ }).last());
  const confirm = await confirmIfAsked(page);
  const m = await msgs(page, 6000);
  await settle(page, 2000);
  return { dates, vendorMatched: vendorCards > 0, invited, confirm, msgs: m, after: new URL(page.url()).pathname };
}

async function createOrder() {
  const page = SH.page;
  await page.goto('/order/buat', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
  await jsClick(page.getByText('FTL', { exact: true }).first()); await page.waitForTimeout(800);
  await pick(page, 'Pilih Jenis Armada', ARMADA, 'QATEST');
  await page.waitForTimeout(800);
  const dimBtn = page.getByRole('button', { name: /Pilih Dimensi/i }).first();
  if (await dimBtn.count()) { await jsClick(dimBtn); await page.waitForTimeout(600); await jsClick(page.locator('[role=option]:visible, li:visible').first()); }
  await page.locator("input[placeholder='Masukkan Jumlah Armada']").fill('1');
  await fillParties(page);
  await jsClick(page.getByRole('button', { name: 'Selanjutnya', exact: true })); await page.waitForTimeout(2500);
  await jsClick(page.getByRole('button', { name: 'Pilih Barang', exact: true })); await page.waitForTimeout(2000);
  await page.locator("input[placeholder='Cari kode/nama barang']").pressSequentially(TAG, { delay: 25 }); await page.waitForTimeout(2000);
  const found = await page.locator('input[id^=pilih-barang-]').count();
  if (!found) return { step: 'barang', error: 'barang QA tidak muncul di Pilih Barang' };
  await page.locator('input[id^=pilih-barang-]').first().click();
  await jsClick(page.getByRole('button', { name: 'Simpan', exact: true }).last()); await page.waitForTimeout(1500);
  await page.locator('table tbody input').first().fill('10');
  const barangRow = await page.locator('table tbody tr').first().textContent().catch(() => '');
  await jsClick(page.getByRole('button', { name: 'Selanjutnya', exact: true })); await page.waitForTimeout(3000);
  await pick(page, 'Pilih Vendor', 'PT. Saksa Timur Mandiri Jaya Abadi (IK)', VENDOR);
  await page.locator('text="DD/MM/YYYY hh:mm" >> visible=true').first().click(); await page.waitForTimeout(800);
  await page.locator('text="28" >> visible=true').first().click(); await page.locator('text="08" >> visible=true').first().click();
  await page.getByText('Vendor dan Harga', { exact: true }).last().click();
  const zero = page.locator("input[placeholder='0']");
  if ((await zero.count()) >= 2) { await zero.nth(0).fill('3'); await zero.nth(1).fill('1500000'); } else await zero.last().fill('1500000');
  await jsClick(page.getByRole('button', { name: 'Selanjutnya', exact: true })); await page.waitForTimeout(3000);
  const review = (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 1500);
  await jsClick(page.getByRole('button', { name: 'Simpan', exact: true }).last());
  const confirm = await confirmIfAsked(page);
  const m = await msgs(page, 7000);
  await settle(page, 2000);
  return { barangRow: (barangRow ?? '').replace(/\s+/g, ' ').slice(0, 200), reviewHasKota: review.includes(N.asal) && review.includes(N.tujuan), confirm, msgs: m, after: new URL(page.url()).pathname };
}


async function setArmadaStatus(status: 'Aktif' | 'Tidak Aktif') {
  const page = A.page;
  await page.goto('/master/unit', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
  const tab = page.getByRole('tab', { name: 'Jenis Armada' }).or(page.getByRole('button', { name: 'Jenis Armada', exact: true })).first();
  if (await tab.count()) { await jsClick(tab); await settle(page, 2000); }
  const row = page.locator('table tbody tr').filter({ hasText: ARMADA }).first();
  const txt = (await row.textContent({ timeout: 10_000 }).catch(() => '')) ?? '';
  if (!txt.includes('QATEST')) throw new Error('QATEST armada row not found (safety stop)');
  const before = txt.replace(/\s+/g, ' ').trim();
  const btn = row.locator('button').filter({ hasText: /Edit/i }).first();
  await jsClick((await btn.count()) ? btn : row.locator('button[aria-label*=Edit i], button[title*=Edit i]').first());
  await page.waitForTimeout(1500);
  const dlg = await dialog(page);
  const sel = dlg.locator('select').filter({ has: page.locator('option', { hasText: 'Tidak Aktif' }) }).first();
  if (await sel.count()) await sel.selectOption({ label: status });
  else {
    await jsClick(dlg.locator('button').filter({ hasText: /^\s*(Aktif|Tidak Aktif|Pilih Status)\s*$/ }).first()); await page.waitForTimeout(600);
    await jsClick(page.locator('[role=option]:visible, li:visible').filter({ hasText: new RegExp(`^\\s*${status}\\s*$`) }).last()); await page.waitForTimeout(400);
  }
  await jsClick(dlg.locator('button').filter({ hasText: /^\s*Simpan\s*$/ }).last());
  return { before, msgs: await msgs(page, 4500) };
}


async function tambahHarga() {
  const page = TR!.page;
  await page.goto(`/vendor-portal/lelang/${PEL_LELANG}`, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 3000);
  await jsClick(page.locator('button:visible, a:visible').filter({ hasText: /Tambah Harga/i }).first()); await settle(page, 3000);
  await jsClick(page.locator('button:visible').filter({ hasText: /^\s*Pilih Pelayaran\s*$/ }).first()); await page.waitForTimeout(800);
  const opts = await page.locator('button:visible, [role=option]:visible').allInnerTexts();
  const hasQa = opts.some((o) => o.includes(N.pelayaran));
  const cari = page.locator("input[placeholder^='Cari pelayaran']:visible").first();
  if (await cari.count()) { await cari.fill(TAG); await page.waitForTimeout(1000); }
  if (!hasQa && !(await page.locator(`text="${N.pelayaran}" >> visible=true`).count())) return { error: 'pelayaran QA tidak ada di pilihan', optsSample: opts.slice(-20) };
  await jsClick(page.locator(`text="${N.pelayaran}" >> visible=true`).last()); await page.waitForTimeout(600);
  const zeros = page.locator("input[placeholder='0']:visible");
  const vals = ['1000000', '11', '2'];
  for (let i = 0; i < Math.min(await zeros.count(), 3); i++) await zeros.nth(i).fill(vals[i]);
  await page.locator('input[placeholder="DD/MM/YYYY"]:visible').first().click({ force: true }); await page.waitForTimeout(800);
  await page.locator('text="28" >> visible=true').first().click().catch(() => undefined); await page.waitForTimeout(500);
  await page.getByText('Harga Penawaran', { exact: true }).first().click().catch(() => undefined);
  await page.locator("textarea[placeholder^='Masukkan Deskripsi Harga']").fill(`${TAG} penawaran uji relasi pelayaran (data uji QA)`);
  const dateVal = await page.locator('input[placeholder="DD/MM/YYYY"]').first().inputValue().catch(() => '');
  await jsClick(page.locator('button:not(aside *):not(header *)').filter({ hasText: /^\s*Simpan\s*$/ }).last());
  await page.waitForTimeout(1200);
  const modal = (await page.locator('h4:visible, h3:visible').allInnerTexts()).filter((t) => /Apakah|Sesuai|yakin/i.test(t));
  const ya = page.locator('button:visible').filter({ hasText: /^\s*Ya\s*$/ }).last();
  if (await ya.count()) { await jsClick(ya); }
  return { hasQa, dateVal, modal, msgs: await msgs(page, 7000), after: new URL(page.url()).pathname };
}
async function penawaranView() {
  const r = await apiGet(TR!, 'vendor/penawaran?tab=SEMUA_PENAWARAN&page=1&limit=100');
  const rows: any[] = r.j?.data ?? [];
  return rows.filter((x) => String(x.keterangan ?? '').includes(TAG) || String(x.pelayaranName ?? '').includes(TAG)).map((x) => ({ id: x.id, noLelang: x.noLelang, pelayaranId: x.pelayaranId, pelayaranName: x.pelayaranName, keterangan: x.keterangan, actions: x.actions }));
}


/** Custom date-time picker: click the n-th empty "DD/MM/YYYY hh:mm" trigger, pick day, type time in the popup's HH:MM box. */
async function pickDateTime(page: Page, day: number, hhmm: string, nextMonth = false) {
  await page.locator('text="DD/MM/YYYY hh:mm" >> visible=true').first().click({ force: true }); await page.waitForTimeout(800);
  if (nextMonth) { await page.locator('button:visible').filter({ has: page.locator('svg') }).filter({ hasNotText: /\S/ }).nth(1).click().catch(() => undefined); await page.waitForTimeout(500); }
  await page.evaluate((d) => {
    const pop = [...document.querySelectorAll('div')].filter((x) => (x as HTMLElement).offsetParent && /MinSenSel/.test((x.textContent ?? '').replace(/\s+/g, '')) && x.getBoundingClientRect().height > 150).pop();
    const cell = pop ? [...pop.querySelectorAll('button, div, span')].find((c) => c.children.length === 0 && (c.textContent ?? '').trim() === String(d) && getComputedStyle(c).color !== 'rgb(209, 213, 219)') : null;
    (cell as HTMLElement | null)?.click();
  }, day);
  await page.waitForTimeout(400);
  const marked = await page.evaluate(() => {
    const i = [...document.querySelectorAll('input')].find((x) => (x as HTMLElement).offsetParent && /^\d{2}:\d{2}$/.test((x as HTMLInputElement).value));
    if (i) i.setAttribute('data-qa-time', '1');
    return !!i;
  });
  if (marked) { const t = page.locator('[data-qa-time]').last(); await t.fill(hhmm); await t.press('Enter').catch(() => undefined); }
  await page.waitForTimeout(400);
  if (await page.getByText('Informasi Umum', { exact: true }).count()) await page.getByText('Informasi Umum', { exact: true }).last().click().catch(() => undefined);
  else await page.locator('h1:visible, h2:visible, h3:visible, h4:visible').first().click().catch(() => undefined);
  await page.evaluate(() => document.querySelectorAll('[data-qa-time]').forEach((e) => e.removeAttribute('data-qa-time')));
  await page.waitForTimeout(300);
}
const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

async function setKontainerStatus(name: string, status: 'Aktif' | 'Tidak Aktif') {
  const page = A.page;
  await page.goto('/master/unit', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
  const tab = page.getByRole('tab', { name: 'Jenis Kontainer' }).or(page.getByRole('button', { name: 'Jenis Kontainer', exact: true })).first();
  if (await tab.count()) { await jsClick(tab); await settle(page, 2000); }
  await page.evaluate((nm) => {
    document.querySelectorAll('[data-qa-row]').forEach((e) => e.removeAttribute('data-qa-row'));
    const r = [...document.querySelectorAll('table tbody tr')].find((tr) => { const t = (tr.textContent ?? '').replace(/\s+/g, ' ').trim(); return new RegExp(`^\\d+\\s*${nm}L :`).test(t); });
    r?.setAttribute('data-qa-row', '1');
  }, name);
  const row = page.locator('[data-qa-row]').first();
  const before = ((await row.textContent({ timeout: 10_000 }).catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
  if (!new RegExp(`${name}L :`).test(before)) throw new Error(`kontainer ${name} exact row not found: ${before}`);
  const btn = row.locator('button').filter({ hasText: /Edit/i }).first();
  await jsClick((await btn.count()) ? btn : row.locator('button[aria-label*=Edit i], button[title*=Edit i]').first()); await page.waitForTimeout(1500);
  const dlg = await dialog(page);
  const sel = dlg.locator('select').filter({ has: page.locator('option', { hasText: 'Tidak Aktif' }) }).first();
  if (await sel.count()) await sel.selectOption({ label: status });
  else { await jsClick(dlg.locator('button').filter({ hasText: /^\s*(Aktif|Tidak Aktif|Pilih Status)\s*$/ }).first()); await page.waitForTimeout(600); await jsClick(page.locator('[role=option]:visible, li:visible').filter({ hasText: new RegExp(`^\\s*${status}\\s*$`) }).last()); }
  await jsClick(dlg.locator('button').filter({ hasText: /^\s*Simpan\s*$/ }).last());
  return { before, msgs: await msgs(page, 4500) };
}

async function fillPartiesFcl(page: Page) {
  await page.locator("input[placeholder='Masukkan Nama Pengirim']").fill(N.pengirim);
  await pick(page, 'Pilih Provinsi', N.prov, TAG, 0);
  await pick(page, 'Pilih Kota/Kab.', N.asal, TAG, 0);
  await page.locator("textarea[placeholder='Masukkan Alamat Asal']").fill('Jl. QA Test relasi (data uji)');
  await page.locator("input[placeholder='Masukkan PIC Pengirim']").fill('QA PIC');
  await page.locator("input[placeholder='Masukkan No. WhatsApp PIC']").nth(0).fill('081200000001');
  await page.locator("input[placeholder='Masukkan Nama Penerima']").fill(N.penerima);
  await pick(page, 'Pilih Provinsi', N.prov, TAG, 0);
  await pick(page, 'Pilih Kota/Kab.', N.tujuan, TAG, 0);
  await page.locator("textarea[placeholder='Masukkan Alamat Tujuan']").fill('Jl. QA Test relasi 2 (data uji)');
  await page.locator("input[placeholder='Masukkan PIC Penerima']").fill('QA PIC 2');
  await page.locator("input[placeholder='Masukkan No. WhatsApp PIC']").nth(1).fill('081200000002');
}

async function inviteAndSave(page: Page) {
  const search = page.locator("input[placeholder='Cari nama vendor']").first();
  await search.fill(VENDOR); await page.waitForTimeout(1800);
  const cbs = page.locator('input[type=checkbox]:visible');
  const n = await cbs.count();
  const listText = (await page.locator('body').innerText()).includes('Saksa');
  if (listText && n >= 2) await cbs.nth(1).check({ force: true });
  const invited = await page.evaluate(() => /(\d+) vendor diundang/.exec(document.body.innerText)?.[0] ?? '');
  if (!listText) return { vendorFound: false, invited };
  await jsClick(page.locator('button:not(aside *)').filter({ hasText: /^\s*Simpan\s*$/ }).last());
  await page.waitForTimeout(1200);
  const ya = page.locator('button:visible').filter({ hasText: /^\s*(Ya|Simpan)\s*$/ }).last();
  if ((await page.locator('h4:visible, h3:visible').filter({ hasText: /Apakah|yakin/i }).count()) && (await ya.count())) await jsClick(ya);
  return { vendorFound: true, invited, msgs: await msgs(page, 6000), after: new URL(page.url()).pathname };
}

async function createLelangFcl(bukaAt: Date) {
  const page = SH.page;
  await page.goto('/lelang/buat', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
  await jsClick(page.getByText('FCL', { exact: true }).first()); await page.waitForTimeout(1200);
  await pickIn(page, page.locator('button:visible').filter({ hasText: /^\s*Pilih Pelabuhan Asal\s*$/ }).first(), 'Tanjung Perak (SUB)', 'Tanjung Perak');
  await jsClick(page.locator('button:visible').filter({ hasText: /^\s*Pilih Pelabuhan Tujuan\s*$/ }).first()); await page.waitForTimeout(700);
  await page.locator("input[placeholder^='Cari']:visible").last().fill('Makassar'); await page.waitForTimeout(1200);
  await jsClick(page.locator('text=/Makassar/ >> visible=true').last()); await page.waitForTimeout(600);
  await jsClick(page.locator('button:visible').filter({ hasText: /^\s*Pilih Durasi Lelang\s*$/ }).first()); await page.waitForTimeout(600);
  await jsClick(page.locator('text="1 Jam" >> visible=true').last()); await page.waitForTimeout(500);
  const t1 = new Date(Date.now() + 86400e3); const t2 = new Date(Date.now() + 2 * 86400e3);
  await pickDateTime(page, bukaAt.getDate(), hm(bukaAt));
  await pickDateTime(page, t1.getDate(), '08:00', t1.getMonth() !== new Date().getMonth());
  await pickDateTime(page, t2.getDate(), '08:00', t2.getMonth() !== new Date().getMonth());
  await pickIn(page, page.locator('button:visible').filter({ hasText: /^\s*Pilih Jenis Kontainer\s*$/ }).first(), '20 DRY');
  await page.keyboard.press('Escape').catch(() => undefined);
  const d2d = page.getByText('Door to Door', { exact: true }).first(); if (await d2d.count()) await jsClick(d2d);
  await page.locator("textarea[placeholder='Masukkan Deskripsi Barang']").fill(`${TAG} lelang FCL uji relasi pelayaran (data uji)`).catch(() => undefined);
  await fillPartiesFcl(page);
  const dates = await page.evaluate(() => [...document.querySelectorAll('button, div, span')].filter((e) => (e as HTMLElement).offsetParent && e.children.length === 0 && /\d{2}\/\d{2}\/\d{4}/.test(e.textContent ?? '')).map((e) => (e.textContent ?? '').trim()).slice(0, 6));
  await jsClick(page.getByRole('button', { name: 'Selanjutnya', exact: true })); await settle(page, 2500);
  const step1Errors = await page.evaluate(() => [...document.querySelectorAll('p, span')].filter((e) => (e as HTMLElement).offsetParent).map((e) => (e.textContent ?? '').trim()).filter((t) => /harus|wajib|minimal|tidak boleh/i.test(t) && t.length < 140));
  if (step1Errors.length) return { dates, step1Errors };
  return { dates, ...(await inviteAndSave(page)) };
}

async function createLelangKontrak() {
  const page = SH.page;
  await page.goto('/lelang-kontrak/buat', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
  await jsClick(page.getByText('FTL', { exact: true }).first()); await page.waitForTimeout(800);
  const buat = page.locator('label:visible, button:visible').filter({ hasText: /^\s*Buat Periode Kontrak\s*$/ }).first();
  if (await buat.count()) { await jsClick(buat); await page.waitForTimeout(800); }
  const now = new Date();
  // order of empty pickers on this form: Tanggal Awal Kontrak, Tanggal Akhir Kontrak, Buka Lelang
  const res: Record<string, unknown> = {};
  res.pickersBefore = await page.locator('text="DD/MM/YYYY hh:mm" >> visible=true').count();
  res.datePlaceholders = await page.locator('text=/DD\\/MM\\/YYYY/ >> visible=true').allInnerTexts();
  const ddInputs = page.locator('text="DD/MM/YYYY" >> visible=true');
  res.ddInputs = await ddInputs.count();
  for (const day of [Number(process.env.PHB_KONTRAK_AWAL ?? 9), Number(process.env.PHB_KONTRAK_AKHIR ?? 31)]) {
    if (!(await ddInputs.count())) break;
    await ddInputs.first().click({ force: true }); await page.waitForTimeout(800);
    await page.locator(`text="${day}" >> visible=true`).first().click().catch(() => undefined);
    await page.waitForTimeout(500); await page.getByText('Informasi Umum', { exact: true }).last().click().catch(() => undefined); await page.waitForTimeout(300);
  }
  res.kontrakDates = await page.evaluate(() => [...document.querySelectorAll('button, div, span, input')].filter((e) => (e as HTMLElement).offsetParent && e.children.length === 0 && /^\d{2}\/\d{2}\/\d{4}$/.test(((e as HTMLInputElement).value || e.textContent || '').trim())).map((e) => ((e as HTMLInputElement).value || e.textContent || '').trim()));
  await jsClick(page.locator('button:visible').filter({ hasText: /^\s*Pilih Durasi Lelang\s*$/ }).first()); await page.waitForTimeout(600);
  await jsClick(page.locator('text="1 Hari" >> visible=true').last()); await page.waitForTimeout(500);
  const buka = new Date(Date.now() + 2 * 86400e3);
  if (await page.locator('text="DD/MM/YYYY hh:mm" >> visible=true').count()) await pickDateTime(page, buka.getDate(), '08:00', buka.getMonth() !== now.getMonth());
  await page.locator("input[placeholder='Masukkan Volume Armada']").fill('10').catch(() => undefined);
  await jsClick(page.locator('button:visible').filter({ hasText: /^\s*Pilih Jenis Armada\s*$/ }).first()); await page.waitForTimeout(700);
  await page.locator('text="CDD Box" >> visible=true').last().click().catch(() => undefined); await page.keyboard.press('Escape').catch(() => undefined);
  await page.locator("textarea[placeholder='Masukkan Deskripsi Barang']").fill(`${TAG} lelang kontrak uji relasi kota (data uji)`).catch(() => undefined);
  await fillPartiesFcl(page);
  res.dates = await page.evaluate(() => [...document.querySelectorAll('button, div, span, input')].filter((e) => (e as HTMLElement).offsetParent && /\d{2}\/\d{2}\/\d{4}/.test((e as HTMLInputElement).value ?? e.textContent ?? '') && e.children.length === 0).map((e) => ((e as HTMLInputElement).value || e.textContent || '').trim()).slice(0, 6));
  await jsClick(page.getByRole('button', { name: 'Selanjutnya', exact: true })); await settle(page, 2500);
  res.step1Errors = await page.evaluate(() => [...document.querySelectorAll('p, span')].filter((e) => (e as HTMLElement).offsetParent).map((e) => (e.textContent ?? '').trim()).filter((t) => /harus|wajib|minimal|tidak boleh/i.test(t) && t.length < 140));
  if ((res.step1Errors as string[]).length) return res;
  // peserta: any first vendor (transporter not needed for the kota relation)
  const cbs = page.locator('input[type=checkbox]:visible'); if ((await cbs.count()) >= 2) await cbs.nth(1).check({ force: true });
  res.invited = await page.evaluate(() => /(\d+) vendor diundang/.exec(document.body.innerText)?.[0] ?? '');
  await jsClick(page.locator('button:not(aside *)').filter({ hasText: /^\s*Simpan\s*$/ }).last()); await page.waitForTimeout(1200);
  const ya = page.locator('button:visible').filter({ hasText: /^\s*Ya\s*$/ }).last(); if (await ya.count()) await jsClick(ya);
  res.msgs = await msgs(page, 6000); res.after = new URL(page.url()).pathname;
  return res;
}

async function findLelangOrder() {
  const res: Record<string, unknown> = {};
  for (const [k, base] of [['lelang', 'lelang?page=1&limit=50'], ['order', 'order?page=1&limit=50']]) {
    const r = await apiGet(SH, base);
    const rows: any[] = r.j?.data?.items ?? r.j?.data ?? [];
    const hit = rows.filter((x) => JSON.stringify(x).includes(TAG));
    res[k] = { st: r.st, count: hit.length, items: hit.slice(0, 3).map((x) => ({ id: x.id, code: x.kodeLelang ?? x.noLelang ?? x.orderCode ?? x.kodeOrder ?? x.nomor ?? x.code, status: x.status, snippet: JSON.stringify(x).slice(0, 600) })) };
  }
  return res;
}

async function detailText(kind: 'lelang' | 'order', id: string) {
  const page = SH.page;
  await page.goto(`/${kind}/${id}`, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 3000);
  const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  const pickName = (n: string) => body.includes(n);
  return {
    url: new URL(page.url()).pathname,
    shows: { asal: pickName(N.asal), tujuan: pickName(N.tujuan), asalRenamed: pickName(`${N.asal} Ubah`), tujuanRenamed: pickName(`${N.tujuan} Ubah`), prov: pickName(N.prov), provRenamed: pickName(`${N.prov} Ubah`), kemasan: pickName(N.kemasan), kemasanRenamed: pickName(`${N.kemasan} Ubah`) },
    snippet: body.slice(0, 1200),
  };
}

test('PHB-MASTER-RELATION', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-RELATION', { module: 'Spek PHB001-003: batasan edit/hapus master yang dipakai order/lelang (staging)', layers: ['UI', 'API'], roles: ['platform_admin', 'shipper_a', 'transporter'] });
  test.setTimeout(90 * 60_000);
  const a = await openV2Session(browser, 'platform_admin', { writes: true }); if ('error' in a) block(info, a.error); A = a as V2Session;
  const sh = await openV2Session(browser, 'shipper_a', { writes: true }); if ('error' in sh) block(info, sh.error); SH = sh as V2Session;
  if (!A.loginOk || !SH.loginOk) block(info, 'login failed');
  state.names = N; save();

  if (PHASE === 'all' || PHASE === 'setup') {
    // ---------------- phase 1: masters
    await step(A, 'R1 admin: tambah provinsi', () => tambahMaster('provinsi', [N.prov]));
    await step(A, 'R1 admin: tambah kota asal', () => tambahMaster('kota', [N.asal], N.prov));
    await step(A, 'R1 admin: tambah kota tujuan', () => tambahMaster('kota', [N.tujuan], N.prov));
    await step(A, 'R1 admin: tambah kemasan', () => tambahMaster('kemasan', [N.kemasan]));
    await step(A, 'R1 admin: tambah pelayaran', () => tambahMaster('pelayaran', [N.pelayaran]));
    state.masters = { prov: await findMaster('provinsi', N.prov), asal: await findMaster('kota', N.asal), tujuan: await findMaster('kota', N.tujuan), kemasan: await findMaster('kemasan', N.kemasan), pelayaran: await findMaster('pelayaran', N.pelayaran) };
    save();
    // ---------------- phase 2: usage
    await step(SH, 'R2 shipper: tambah barang (kemasan QA)', () => createBarang());
    await step(SH, 'R2 shipper: buat lelang FTL (kota QA)', () => createLelang());
    await step(SH, 'R2 shipper: buat order FTL (kota QA + barang QA)', () => createOrder());
    state.usage = await findLelangOrder();
    const kem = state.masters && (state.masters as any).kemasan;
    if (kem?.id) state.kemasanDetailAfterUse = (await apiGet(A, `kemasans/${kem.id}`)).j?.data;
    save();
  }
  if (PHASE === 'setup2') {
    await step(A, 'S2 admin: tambah provinsi (dipakai) + provinsi kontrol', () => tambahMaster('provinsi', [N.prov, N.provCtl]));
    await step(A, 'S2 admin: tambah kota asal', () => tambahMaster('kota', [N.asal], N.prov));
    await step(A, 'S2 admin: tambah kota tujuan', () => tambahMaster('kota', [N.tujuan], N.prov));
    await step(A, 'S2 admin: tambah kota kontrol (tidak dipakai)', () => tambahMaster('kota', [N.kotaCtl], N.provCtl));
    await step(A, 'S2 admin: tambah kemasan', () => tambahMaster('kemasan', [N.kemasan]));
    await step(SH, 'S2 shipper: tambah barang (kemasan QA)', () => createBarang());
    await step(SH, 'S2 shipper: buat lelang FTL (kota QA)', () => createLelang());
    await step(A, 'S2 admin: aktifkan sementara armada QATEST CDD Box', () => setArmadaStatus('Aktif'));
    try { await step(SH, 'S2 shipper: buat order FTL (kota QA + barang QA)', () => createOrder()); }
    finally { await step(A, 'S2 admin: nonaktifkan lagi armada QATEST CDD Box', () => setArmadaStatus('Tidak Aktif')); }
    state.usage = await findLelangOrder(); save();
  }
  if (PHASE === 'try2') {
    state.usage = await findLelangOrder();
    const u = state.usage as any; const lel = u?.lelang?.items?.[0]; const ord = u?.order?.items?.[0];
    await step(A, 'T2 kota kontrol (tidak dipakai): ubah nama', () => editMaster('kota', N.kotaCtl, { newName: `${N.kotaCtl} Ubah` }));
    await step(A, 'T2 provinsi kontrol (punya kota, tidak dipakai lelang/order): ubah nama', () => editMaster('provinsi', N.provCtl, { newName: `${N.provCtl} Ubah` }));
    await step(A, 'T2 kota asal (dipakai lelang+order): ubah nama', () => editMaster('kota', N.asal, { newName: `${N.asal} Ubah` }));
    await step(A, 'T2 provinsi (dipakai): nonaktifkan', () => editMaster('provinsi', N.prov, { status: 'Tidak Aktif' }));
    await step(A, 'T2 provinsi (dipakai): aktifkan lagi', () => editMaster('provinsi', N.prov, { status: 'Aktif' }));
    await step(A, 'T2 provinsi kontrol: nonaktifkan', () => editMaster('provinsi', `${N.provCtl} Ubah`, { status: 'Tidak Aktif' }).catch(() => editMaster('provinsi', N.provCtl, { status: 'Tidak Aktif' })));
    state.after = { prov: await findMaster('provinsi', N.prov), provCtl: (await findMaster('provinsi', `${N.provCtl} Ubah`)) ?? (await findMaster('provinsi', N.provCtl)), asal: (await findMaster('kota', `${N.asal} Ubah`)) ?? (await findMaster('kota', N.asal)), kotaCtl: (await findMaster('kota', `${N.kotaCtl} Ubah`)) ?? (await findMaster('kota', N.kotaCtl)) };
    save();
    if (lel?.id) await step(SH, 'T2 detail lelang setelah ubah nama kota', () => detailText('lelang', lel.id));
    if (ord?.id) await step(SH, 'T2 detail order setelah ubah nama kota', () => detailText('order', ord.id));
  }
  if (PHASE === 'cleanup') {
    // unused QA masters of both rounds (tags from env PHB_REL_TAGS, comma list); used ones stay (in use by order/lelang/barang)
    const tags = (process.env.PHB_REL_TAGS ?? TAG).split(',');
    for (const t of tags) {
      for (const [m, name] of [['kota', `${t} KotaKontrol Ubah`], ['provinsi', `${t} ProvKontrol`], ['pelayaran', `${t} Pelayaran`]] as Array<[string, string]>) {
        if (!(await findMaster(m, name))) continue;
        await step(A, `C hapus ${m} tidak dipakai: ${name}`, async () => {
          const page = A.page;
          await page.goto(`/master/${m}`, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 1800);
          const ter = page.locator('button:not(aside *)').filter({ hasText: /^\s*Terapkan\s*$/ }).first();
          if (!(await ter.isVisible().catch(() => false))) { await jsClick(page.locator('button:not(aside *)').filter({ hasText: /^\s*Filter\s*$/ }).first()); await page.waitForTimeout(800); }
          await page.getByPlaceholder(FILTER_PH[m]).first().fill(name); await jsClick(ter); await settle(page, 1800);
          const row = page.locator('table tbody tr').filter({ hasText: name }).first();
          if (!((await row.textContent().catch(() => '')) ?? '').includes('QATEST')) throw new Error('not QA (stop)');
          const btn = row.locator('button').filter({ hasText: /Hapus/i }).first();
          await jsClick((await btn.count()) ? btn : row.locator('button[aria-label*=Hapus i], button[title*=Hapus i]').first()); await page.waitForTimeout(900);
          await jsClick(page.locator('button:visible').filter({ hasText: /^\s*Hapus\s*$/ }).last());
          return { msgs: await msgs(page, 4000) };
        });
      }
    }
    // cancel the QA lelang (they would open on 28/12 and notify the invited vendor)
    for (const id of (process.env.PHB_REL_LELANG ?? '').split(',').filter(Boolean)) {
      await step(SH, `C batalkan lelang ${id}`, async () => {
        const page = SH.page;
        const KB = process.env.PHB_REL_KONTRAK ? 'lelang-kontrak' : 'lelang';
        const det = await apiGet(SH, `${KB}/${id}`);
        const dd = det.j?.data;
        if (!dd || !String(dd.deskripsiBarang ?? '').includes('QATEST')) throw new Error('not a QA lelang (stop)');
        await page.goto(`/${KB}`, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 3000);
        const rowFound = await page.evaluate((no) => {
          document.querySelectorAll('[data-qa-card]').forEach((e) => e.removeAttribute('data-qa-card'));
          const el = [...document.querySelectorAll('*')].find((e) => e.children.length === 0 && (e.textContent ?? '').trim() === no);
          let p: HTMLElement | null = el ? (el as HTMLElement).parentElement : null;
          while (p && !(p.querySelectorAll('button').length >= 1 && p.getBoundingClientRect().width > 600)) p = p.parentElement;
          if (p) p.setAttribute('data-qa-card', '1');
          return !!p;
        }, dd.noLelang);
        const card = page.locator('[data-qa-card]');
        const buttons = rowFound ? await card.locator('button').evaluateAll((bs) => bs.map((b) => `${(b.textContent ?? '').trim()}|${b.getAttribute('aria-label') ?? ''}`)) : [];
        if (rowFound) { await jsClick(card.locator('button').last()); await page.waitForTimeout(900); }
        const menu = await page.locator('[role=menuitem]:visible, [role=menu] button:visible, button:visible').filter({ hasText: /Batalkan/i }).allInnerTexts().catch(() => []);
        let btn = page.locator('[role=menuitem]:visible, button:visible, a:visible').filter({ hasText: /Batalkan/i }).first();
        if (!(await btn.count())) return { status: dd.status, rowFound, buttons, menu, note: 'tombol Batalkan tidak ditemukan' };
        await jsClick(btn); await page.waitForTimeout(1000);
        const ta = page.locator('textarea:visible').first();
        if (await ta.count()) await ta.fill('Data uji QA (uji relasi master), dibatalkan oleh QA');
        const modalText = (await (await dialog(page)).textContent().catch(() => '') ?? '').replace(/\s+/g, ' ').slice(0, 300);
        await jsClick(page.locator('button:visible').filter({ hasText: /^\s*(Ya|Ya, Batalkan|Batalkan Lelang|Batalkan Order|Batalkan|Konfirmasi|Simpan)\s*$/ }).last());
        const m2 = await msgs(page, 5000);
        const after = (await apiGet(SH, `${KB}/${id}`)).j?.data?.status;
        return { before: dd.status, modalText, msgs: m2, after };
      });
    }
  }
  if (PHASE === 'pel') {
    const t = await openV2Session(browser, 'transporter', { writes: true }); if ('error' in t) block(info, t.error); TR = t as V2Session;
    const ctl = `${TAG} PelKontrol`;
    await step(A, 'P1 admin: tambah pelayaran (dipakai) + pelayaran kontrol', () => tambahMaster('pelayaran', [N.pelayaran, ctl]));
    state.pel = { used: await findMaster('pelayaran', N.pelayaran), ctl: await findMaster('pelayaran', ctl) }; save();
    await step(TR, 'P2 transporter: tambah harga FCL dengan pelayaran QA', () => tambahHarga());
    state.penawaran = await penawaranView(); save();
    await step(A, 'P3 pelayaran kontrol (tidak dipakai): ubah nama', () => editMaster('pelayaran', ctl, { newName: `${ctl} Ubah` }));
    await step(A, 'P3 pelayaran dipakai: ubah nama', () => editMaster('pelayaran', N.pelayaran, { newName: `${N.pelayaran} Ubah` }));
    const cur = (await findMaster('pelayaran', `${N.pelayaran} Ubah`)) ? `${N.pelayaran} Ubah` : N.pelayaran;
    state.penawaranAfterRename = await penawaranView(); save();
    await step(A, 'P3 pelayaran dipakai: nonaktifkan', () => editMaster('pelayaran', cur, { status: 'Tidak Aktif' }));
    state.penawaranAfterNonaktif = await penawaranView();
    state.pelOptionsAfterNonaktif = (await apiGet(TR, 'vendor/penawaran/pelayaran-options')).j?.data?.map((x: any) => x.name);
    save();
    await step(A, 'P3 pelayaran dipakai: aktifkan lagi', () => editMaster('pelayaran', cur, { status: 'Aktif' }));
    await step(A, 'P3 pelayaran dipakai: hapus', () => hapusMaster('pelayaran', cur));
    await step(A, 'P3 pelayaran kontrol: hapus', () => hapusMaster('pelayaran', `${ctl} Ubah`).catch(() => hapusMaster('pelayaran', ctl)));
    state.pelFinal = { used: await findMaster('pelayaran', cur), ctl: (await findMaster('pelayaran', `${ctl} Ubah`)) ?? (await findMaster('pelayaran', ctl)) };
    state.penawaranAfterHapus = await penawaranView(); save();
    await TR.close();
  }
  if (PHASE === 'pelclean') {
    const t = await openV2Session(browser, 'transporter', { writes: true }); if ('error' in t) block(info, t.error); TR = t as V2Session;
    await step(TR, 'PC transporter: hapus penawaran uji', async () => {
      const page = TR!.page;
      const list = await penawaranView();
      if (!list.length) return 'tidak ada penawaran QA';
      const pw = list[0];
      await page.goto(`/vendor-portal/lelang/${PEL_LELANG}`, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 3000);
      const found = await page.evaluate((tag) => {
        document.querySelectorAll('[data-qa-card]').forEach((e) => e.removeAttribute('data-qa-card'));
        const el = [...document.querySelectorAll('*')].find((e) => e.children.length === 0 && (e.textContent ?? '').includes(tag));
        let p: HTMLElement | null = el ? (el as HTMLElement).parentElement : null;
        while (p && !(p.querySelectorAll('button').length >= 1 && p.getBoundingClientRect().width > 500)) p = p.parentElement;
        if (p) p.setAttribute('data-qa-card', '1');
        return !!p;
      }, TAG);
      const card = page.locator('[data-qa-card]');
      const btns = found ? await card.locator('button').evaluateAll((bs) => bs.map((b) => `${(b.textContent ?? '').trim()}|${b.getAttribute('aria-label') ?? ''}`)) : [];
      let del = card.locator('button').filter({ hasText: /Hapus/i }).first();
      if (found && !(await del.count())) { await jsClick(card.locator('button').last()); await page.waitForTimeout(800); del = page.locator('[role=menuitem]:visible, button:visible').filter({ hasText: /Hapus/i }).first(); }
      if (!(await del.count())) return { found, btns, note: 'tombol hapus tidak ditemukan' };
      await jsClick(del); await page.waitForTimeout(900);
      await jsClick(page.locator('button:visible').filter({ hasText: /^\s*(Hapus|Ya|Ya, Hapus)\s*$/ }).last());
      const m = await msgs(page, 5000);
      return { penawaranId: pw.id, btns, msgs: m, after: await penawaranView() };
    });
    await TR.close();
  }
  if (PHASE === 'fclbid') {
    const t = await openV2Session(browser, 'transporter', { writes: true }); if ('error' in t) block(info, t.error); TR = t as V2Session;
    await step(TR, 'F3 transporter: tambah harga FCL dengan pelayaran QA', () => tambahHarga());
    state.penawaran = await penawaranView(); save();
    await step(TR, 'F4 transporter: buka form Tambah Jadwal (belum simpan)', async () => {
      const page = TR!.page;
      const pw = (state.penawaran as any[])[0];
      if (!pw) return 'penawaran QA tidak ada';
      const det = await apiGet(TR!, `vendor/penawaran/${pw.id}`);
      await page.goto('/vendor-portal/penawaran', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 3000);
      const found = await page.evaluate((tag) => { document.querySelectorAll('[data-qa-card]').forEach((e) => e.removeAttribute('data-qa-card')); const el = [...document.querySelectorAll('*')].find((e) => e.children.length === 0 && (e.textContent ?? '').includes(tag)); let p: HTMLElement | null = el ? (el as HTMLElement).parentElement : null; while (p && !(p.querySelectorAll('button').length >= 1 && p.getBoundingClientRect().width > 600)) p = p.parentElement; if (p) p.setAttribute('data-qa-card', '1'); return !!p; }, TAG);
      const btns = found ? await page.locator('[data-qa-card] button').allInnerTexts() : [];
      let tj = page.locator('[data-qa-card] button, [data-qa-card] a').filter({ hasText: /Tambah Jadwal|Input Jadwal|Jadwal/i }).first();
      if (found && !(await tj.count())) { await jsClick(page.locator('[data-qa-card] button').last()); await page.waitForTimeout(800); tj = page.locator('[role=menuitem]:visible, button:visible, a:visible').filter({ hasText: /Tambah Jadwal|Input Jadwal/i }).first(); }
      if (await tj.count()) { await jsClick(tj); await settle(page, 3000); }
      const form = await page.evaluate(() => { const vis = (e: Element) => (e as HTMLElement).offsetParent !== null && !e.closest('aside, header'); return { url: location.pathname + location.search, headings: [...document.querySelectorAll('h1,h2,h3,h4')].filter(vis).map((h) => (h.textContent ?? '').trim()), labels: [...document.querySelectorAll('label')].filter(vis).map((l) => (l.textContent ?? '').replace(/\s+/g, ' ').trim()), buttons: [...new Set([...document.querySelectorAll('button')].filter(vis).map((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim()).filter((x) => x && x.length < 60))], inputs: [...document.querySelectorAll('input, textarea')].filter(vis).map((i) => `${(i as HTMLInputElement).type}:${i.getAttribute('placeholder') ?? ''}`) }; });
      return { detailSt: det.st, detailKeys: Object.keys(det.j?.data ?? {}).slice(0, 40), found, btns, form };
    });
    await TR.close();
  }
  if (PHASE === 'fcljadwal') {
    const t = await openV2Session(browser, 'transporter', { writes: true }); if ('error' in t) block(info, t.error); TR = t as V2Session;
    const pw = (await penawaranView())[0];
    if (!process.env.PHB_SKIP_EDIT) await step(TR, 'F5a transporter: edit harga, Mulai Berlaku = hari ini', async () => {
      if (!pw) return 'penawaran QA tidak ada';
      const page = TR!.page;
      await page.goto(`/vendor-portal/penawaran/${pw.id}/edit`, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 3000);
      const inp = page.locator('input[placeholder="DD/MM/YYYY"]:visible').first();
      const before = await inp.inputValue().catch(() => '');
      await inp.click({ force: true }); await page.waitForTimeout(700);
      await page.locator(`text="${new Date().getDate()}" >> visible=true`).first().click().catch(() => undefined); await page.waitForTimeout(400);
      await page.getByText('Harga Penawaran', { exact: true }).first().click().catch(() => undefined);
      const after = await inp.inputValue().catch(() => '');
      await jsClick(page.locator('button:not(aside *):not(header *)').filter({ hasText: /^\s*Simpan\s*$/ }).last()); await page.waitForTimeout(1200);
      const ya = page.locator('button:visible').filter({ hasText: /^\s*Ya\s*$/ }).last(); if (await ya.count()) await jsClick(ya);
      return { before, after, msgs: await msgs(page, 6000), url: new URL(page.url()).pathname };
    });
    await step(TR, 'F5 transporter: tambah jadwal kapal (Direct, pelayaran QA)', async () => {
      if (!pw) return 'penawaran QA tidak ada';
      const page = TR!.page;
      await page.goto(`/vendor-portal/penawaran/${pw.id}/jadwal/tambah`, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 3000);
      const direct = page.locator('button:visible, label:visible').filter({ hasText: /^\s*Direct/ }).first(); if (await direct.count()) await jsClick(direct);
      await page.locator("input[placeholder='Masukkan Nama Kapal']").fill(`${TAG} KAPAL UJI`);
      await page.locator("input[placeholder='Masukkan Voyage']").fill('QA001');
      const d1 = new Date(Date.now() + 86400e3); const d2 = new Date(Date.now() + 2 * 86400e3); const d4 = new Date(Date.now() + 4 * 86400e3);
      const nm = (d: Date) => d.getMonth() !== new Date().getMonth();
      const pickers = await page.locator('text="DD/MM/YYYY" >> visible=true').count();
      const dateOnly = async (day: number) => {
        await page.locator('text="DD/MM/YYYY" >> visible=true').first().click({ force: true }); await page.waitForTimeout(700);
        await page.locator(`text="${day}" >> visible=true`).first().click().catch(() => undefined); await page.waitForTimeout(400);
        await page.getByText('Detail Kapal Utama', { exact: true }).first().click().catch(() => undefined); await page.waitForTimeout(300);
      };
      // jadwal must fit inside the lelang "Rencana Kirim" window (server: "Jadwal Kapal melewati Rencana Akhir Kirim")
      const today = new Date();
      await dateOnly(today.getDate()); // Open Stack
      await pickDateTime(page, today.getDate(), process.env.PHB_J_CLOSE ?? '22:00', false); // Closing Time
      await dateOnly(d1.getDate()); // ETD
      await dateOnly(d2.getDate()); // ETA
      void d4; void nm;
      const vals = await page.evaluate(() => [...document.querySelectorAll('button, div, span')].filter((e) => (e as HTMLElement).offsetParent && e.children.length === 0 && /\d{2}\/\d{2}\/\d{4}/.test(e.textContent ?? '')).map((e) => (e.textContent ?? '').trim()).slice(0, 6));
      await jsClick(page.locator('button:not(aside *):not(header *)').filter({ hasText: /^\s*Simpan\s*$/ }).last());
      await page.waitForTimeout(1200);
      const ya = page.locator('button:visible').filter({ hasText: /^\s*Ya\s*$/ }).last(); if (await ya.count()) await jsClick(ya);
      return { pickers, vals, msgs: await msgs(page, 6000), after: new URL(page.url()).pathname };
    });
    state.jadwal = (await apiGet(TR, `vendor/penawaran/${pw?.id}`)).j?.data; save();
    await TR.close();
  }
  if (PHASE === 'fcltry') {
    const t = await openV2Session(browser, 'transporter', { writes: true }); if ('error' in t) block(info, t.error); TR = t as V2Session;
    state.before = { pel: await findMaster('pelayaran', N.pelayaran), asal: await findMaster('kota', N.asal), penawaran: await penawaranView() };
    const ordList = await apiGet(SH, 'order?page=1&limit=50');
    state.ordersBefore = ((ordList.j?.data ?? []) as any[]).filter((x) => JSON.stringify(x).includes(TAG)).map((x) => ({ id: x.id, code: x.orderCode, st: x.status, serviceType: x.serviceType, pelayaranId: x.pelayaranId, pelayaranName: x.pelayaranName, kotaAsalId: x.kotaAsalId }));
    save();
    await step(A, 'T3 pelayaran (dipakai penawaran+jadwal+order FCL): hapus', () => hapusMaster('pelayaran', N.pelayaran));
    await step(A, 'T3 kota asal (dipakai lelang kontrak + lelang FCL + order): hapus', () => hapusMaster('kota', N.asal));
    state.after = { pel: await findMaster('pelayaran', N.pelayaran), asal: await findMaster('kota', N.asal), penawaran: await penawaranView() };
    const ordList2 = await apiGet(SH, 'order?page=1&limit=50');
    state.ordersAfter = ((ordList2.j?.data ?? []) as any[]).filter((x) => JSON.stringify(x).includes(TAG)).map((x) => ({ id: x.id, code: x.orderCode, st: x.status, pelayaranId: x.pelayaranId, pelayaranName: x.pelayaranName, kotaAsalId: x.kotaAsalId, kotaAsalName: x.kotaAsalName }));
    save();
    await step(A, 'T4 admin: kembalikan kontainer 20 DRY ke Tidak Aktif', () => setKontainerStatus('20 DRY', 'Tidak Aktif'));
    await TR.close();
  }
  if (PHASE === 'fclorder') {
    const url = process.env.ORD_URL ?? '';
    await step(SH, 'F6 shipper: buat order FCL dari penawaran (pelayaran QA)', async () => {
      const page = SH.page;
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 6000); await page.waitForTimeout(2000);
      const trail: unknown[] = [];
      for (let i = 0; i < 8; i++) {
        const num = page.locator('input[type=number]:visible');
        for (let k = 0; k < await num.count(); k++) if (!(await num.nth(k).inputValue())) await num.nth(k).fill('1');
        const pb = page.getByRole('button', { name: 'Pilih Barang', exact: true });
        if (await pb.count()) {
          await jsClick(pb); await page.waitForTimeout(2000);
          await page.locator("input[placeholder='Cari kode/nama barang']").pressSequentially('QATEST', { delay: 25 }).catch(() => undefined); await page.waitForTimeout(2000);
          if (await page.locator('input[id^=pilih-barang-]').count()) { await page.locator('input[id^=pilih-barang-]').first().click(); await jsClick(page.getByRole('button', { name: 'Simpan', exact: true }).last()); await page.waitForTimeout(1500); }
          const q = page.locator('table tbody input:visible').first(); if (await q.count()) await q.fill('10');
        }
        const pk = page.locator('text="DD/MM/YYYY hh:mm" >> visible=true');
        if (await pk.count()) { const md = new Date(Date.now() + Number(process.env.PHB_MUAT_DAYS ?? 1) * 86400e3); await pickDateTime(page, md.getDate(), process.env.PHB_MUAT_TIME ?? '12:00', md.getMonth() !== new Date().getMonth()); }
        const errs = await page.evaluate(() => [...document.querySelectorAll('p, span')].filter((e) => (e as HTMLElement).offsetParent).map((e) => (e.textContent ?? '').trim()).filter((t) => /harus|wajib|minimal|tidak dapat/i.test(t) && t.length < 140));
        const labels = await page.evaluate(() => [...document.querySelectorAll('label, h3, h4')].filter((e) => (e as HTMLElement).offsetParent && !e.closest('aside, header')).map((l) => (l.textContent ?? '').replace(/\s+/g, ' ').trim()).slice(0, 15));
        trail.push({ i, labels, errs });
        const nx = page.getByRole('button', { name: 'Selanjutnya', exact: true });
        if (await nx.count()) { await jsClick(nx); const t = await msgs(page, 2500); (trail[trail.length - 1] as Record<string, unknown>).after = t; (trail[trail.length - 1] as Record<string, unknown>).muat = await page.evaluate(() => [...document.querySelectorAll('input')].filter((x) => (x as HTMLElement).offsetParent).map((x) => (x as HTMLInputElement).value).filter(Boolean)); await settle(page, 1500); continue; }
        break;
      }
      const sv = page.locator('button:not(aside *):not(header *)').filter({ hasText: /^\s*(Simpan|Buat Order|Kirim)\s*$/ }).last();
      if (!(await sv.count())) return { trail, note: 'tombol Simpan tidak ada' };
      await jsClick(sv); await page.waitForTimeout(1500);
      const ya = page.locator('button:visible').filter({ hasText: /^\s*(Ya|Simpan|Lanjutkan)\s*$/ }).last();
      if ((await page.locator('h3:visible, h4:visible').filter({ hasText: /Apakah|yakin|Konfirmasi/i }).count()) && (await ya.count())) await jsClick(ya);
      return { trail, msgs: await msgs(page, 7000), after: new URL(page.url()).pathname };
    });
    const ordList = await apiGet(SH, 'order?page=1&limit=20');
    state.orders = ((ordList.j?.data ?? []) as any[]).filter((x) => JSON.stringify(x).includes(TAG)).map((x) => ({ id: x.id, code: x.orderCode, st: x.status, pelayaranId: x.pelayaranId, pelayaranName: x.pelayaranName, kotaAsalId: x.kotaAsalId }));
    save();
  }
  if (PHASE === 'recheck') {
    // Re-test of QC-073/074/075 after the developer fix (user 2026-12-03). Uses leftover QA masters that are still in use
    // + new QA control/pelayaran data of this TAG. Every change of a leftover master is reverted when it succeeds.
    const S_PROV = 'QATEST202612021033S Prov'; const S_KOTA = 'QATEST202612021033S Kota Tujuan'; const F_KOTA = 'QATEST202612021420F Kota Tujuan';
    // ---- QC-075 provinsi punya kota: status + nama
    await step(A, 'K1 QC-075 provinsi punya kota: nonaktifkan', () => editMaster('provinsi', S_PROV, { status: 'Tidak Aktif' }));
    const p1 = await findMaster('provinsi', S_PROV); state.k1Status = p1?.status;
    if (p1 && p1.status === false) await step(A, 'K1 revert: aktifkan lagi', () => editMaster('provinsi', S_PROV, { status: 'Aktif' }));
    await step(A, 'K1 QC-075 provinsi punya kota: ubah nama', () => editMaster('provinsi', S_PROV, { newName: `${S_PROV} Ubah` }));
    if (await findMaster('provinsi', `${S_PROV} Ubah`)) await step(A, 'K1 revert: nama kembali', () => editMaster('provinsi', `${S_PROV} Ubah`, { newName: S_PROV }));
    state.k1Final = await findMaster('provinsi', S_PROV); save();
    // ---- QC-073 kota dipakai + provinsi punya kota: hapus
    await step(A, `K2 QC-073 hapus kota dipakai order FTL: ${S_KOTA}`, () => hapusMaster('kota', S_KOTA));
    await step(A, `K2 QC-073 hapus kota dipakai lelang+order FCL: ${F_KOTA}`, () => hapusMaster('kota', F_KOTA));
    await step(A, `K2 QC-073 hapus provinsi punya kota: ${S_PROV}`, () => hapusMaster('provinsi', S_PROV));
    state.k2After = { sKota: await findMaster('kota', S_KOTA), fKota: await findMaster('kota', F_KOTA), sProv: await findMaster('provinsi', S_PROV) };
    if (process.env.PHB_RECHECK_ONLY !== 'k12') {
    // control: unused prov + kota must still be deletable
    await step(A, 'K2 kontrol: tambah provinsi + kota tidak dipakai', async () => ({ p: await tambahMaster('provinsi', [N.provCtl]), k: await tambahMaster('kota', [N.kotaCtl], N.provCtl) }));
    await step(A, 'K2 kontrol: hapus kota tidak dipakai', () => hapusMaster('kota', N.kotaCtl));
    await step(A, 'K2 kontrol: hapus provinsi tanpa kota', () => hapusMaster('provinsi', N.provCtl));
    state.k2Ctl = { kota: await findMaster('kota', N.kotaCtl), prov: await findMaster('provinsi', N.provCtl) }; save();
    // ---- QC-074 pelayaran dipakai penawaran: hapus
    const t = await openV2Session(browser, 'transporter', { writes: true }); if ('error' in t) block(info, t.error); TR = t as V2Session;
    await step(A, 'K3 QC-074 admin: tambah pelayaran uji', () => tambahMaster('pelayaran', [N.pelayaran]));
    await step(TR, 'K3 QC-074 transporter: tambah harga FCL dengan pelayaran uji', () => tambahHarga());
    state.k3Penawaran = await penawaranView(); save();
    await step(A, 'K3 QC-074 hapus pelayaran dipakai penawaran', () => hapusMaster('pelayaran', N.pelayaran));
    state.k3After = { pel: await findMaster('pelayaran', N.pelayaran), penawaran: await penawaranView() }; save();
    await TR.close();
    }
  }
  if (PHASE === 'kotadel') {
    await step(A, 'T3 kota asal (dipakai lelang kontrak + lelang FCL + order FCL): hapus', () => hapusMaster('kota', N.asal));
    state.asalAfter = await findMaster('kota', N.asal);
    const ids = (process.env.PEEK_IDS ?? '').split(',').filter(Boolean);
    const det: Record<string, unknown> = {};
    for (const p of ids) { const r = await apiGet(SH, p); const d = r.j?.data ?? {}; det[p] = { st: r.st, status: d.status, kotaAsalId: d.kotaAsalId, kotaAsalName: d.kotaAsalName, pelayaranId: d.pelayaranId, pelayaranName: d.pelayaranName, pengirim: Array.isArray(d.pengirim) ? d.pengirim.map((x: any) => ({ cityId: x.cityId, cityName: x.cityName })) : undefined }; }
    state.details = det; save();
  }
  if (PHASE === 'mst') {
    const C1 = N.asal, C2 = N.tujuan;
    await step(A, 'M1 admin: tambah provinsi + 2 kota', async () => ({ prov: await tambahMaster('provinsi', [N.prov]), k1: await tambahMaster('kota', [C1], N.prov), k2: await tambahMaster('kota', [C2], N.prov) }));
    await step(SH, 'M2 shipper: tambah consignee (kota 1)', async () => {
      const page = SH.page;
      await page.goto('/master/consignee', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
      await jsClick(page.locator('button:visible').filter({ hasText: /^\s*Tambah Consignee\s*$/ }).first()); await page.waitForTimeout(1200);
      await page.locator("input[placeholder='Masukkan Nama Consignee']").fill(`${TAG} Consignee`);
      await pickIn(page, page.locator('button:visible').filter({ hasText: /^\s*Pilih Provinsi\s*$/ }).first(), N.prov, TAG);
      await pickIn(page, page.locator('button:visible').filter({ hasText: /^\s*Pilih Kota\/Kab\.\s*$/ }).first(), C1, TAG);
      await page.locator("textarea[placeholder='Masukkan Alamat']").fill('Jl. QA consignee (data uji)').catch(() => undefined);
      await jsClick(page.locator('button:visible').filter({ hasText: /^\s*Simpan\s*$/ }).last());
      return { msgs: await msgs(page, 5000) };
    });
    await step(SH, 'M3 shipper: tambah waktu perjalanan (kota 1 -> kota 2)', async () => {
      const page = SH.page;
      await page.goto('/master/waktu-perjalanan/tambah', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
      await pickIn(page, page.locator('button:visible').filter({ hasText: /^\s*Pilih Kota\s*$/ }).first(), C1, TAG);
      await pickIn(page, page.locator('button:visible').filter({ hasText: /^\s*Pilih Kota\s*$/ }).first(), C2, TAG);
      await page.locator("input[placeholder='0']:visible").first().fill('7');
      await jsClick(page.locator('button:not(aside *):not(header *)').filter({ hasText: /^\s*Simpan\s*$/ }).last());
      return { msgs: await msgs(page, 5000), after: new URL(page.url()).pathname };
    });
    await step(A, 'M4 admin: tambah pelabuhan (kota 2)', async () => {
      const page = A.page;
      await page.goto('/master/pelabuhan/tambah', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
      await page.locator("input[placeholder='Masukkan UN Code']").fill(`QA${TAG.slice(-5)}`);
      await page.locator("input[placeholder='Masukan Nama Pelabuhan']").fill(`${TAG} Pelabuhan`);
      await pickIn(page, page.locator('button:visible').filter({ hasText: /^\s*Pilih Kota\/Kab\.\s*$/ }).first(), C2, TAG);
      await jsClick(page.locator('button:not(aside *):not(header *)').filter({ hasText: /^\s*Simpan\s*$/ }).last());
      return { msgs: await msgs(page, 5000), after: new URL(page.url()).pathname };
    });
    const look = async () => {
      const c = await apiGet(SH, 'consignees?page=1&limit=100'); const w = await apiGet(SH, 'waktu-perjalanan?page=1&limit=100'); const p = await apiGet(A, `pelabuhans?page=1&limit=100&name=${encodeURIComponent(TAG)}`);
      const pick = (r: any) => ((r.j?.data?.items ?? r.j?.data ?? []) as any[]).filter((x) => JSON.stringify(x).includes(TAG)).map((x) => JSON.stringify(x).slice(0, 400));
      return { consignee: { st: c.st, rows: pick(c) }, waktu: { st: w.st, rows: pick(w) }, pelabuhan: { st: p.st, rows: pick(p) } };
    };
    state.used = await look(); save();
    await step(A, 'M5 kota 1 (dipakai consignee + waktu perjalanan): ubah nama', () => editMaster('kota', C1, { newName: `${C1} Ubah` }));
    await step(A, 'M5 kota 2 (dipakai waktu perjalanan + pelabuhan): nonaktifkan', () => editMaster('kota', C2, { status: 'Tidak Aktif' }));
    await step(A, 'M5 kota 2: aktifkan lagi', () => editMaster('kota', C2, { status: 'Aktif' }));
    state.afterEdit = await look(); save();
    const c1 = (await findMaster('kota', `${C1} Ubah`)) ? `${C1} Ubah` : C1;
    await step(A, 'M6 kota 1 (dipakai consignee + waktu perjalanan): hapus', () => hapusMaster('kota', c1));
    await step(A, 'M6 kota 2 (dipakai waktu perjalanan + pelabuhan): hapus', () => hapusMaster('kota', C2));
    await step(A, 'M6 provinsi (dipakai consignee): hapus', () => hapusMaster('provinsi', N.prov));
    state.final = { k1: await findMaster('kota', c1), k2: await findMaster('kota', C2), prov: await findMaster('provinsi', N.prov) };
    state.afterDelete = await look(); save();
  }
  if (PHASE === 'mst2') {
    // Re-test QC-073 (2026-12-04): each kota used by ONE master only. KC = consignee, KW1/KW2 = waktu perjalanan, KP = pelabuhan.
    const KC = `${TAG} Kota Consignee`, KW1 = `${TAG} Kota Waktu1`, KW2 = `${TAG} Kota Waktu2`, KP = `${TAG} Kota Pelabuhan`;
    await step(A, 'M1 admin: tambah provinsi + 4 kota', async () => ({ prov: await tambahMaster('provinsi', [N.prov]), k: await tambahMaster('kota', [KC], N.prov), k2: await tambahMaster('kota', [KW1], N.prov), k3: await tambahMaster('kota', [KW2], N.prov), k4: await tambahMaster('kota', [KP], N.prov) }));
    await step(SH, 'M2 shipper: tambah consignee (kota consignee)', async () => {
      const page = SH.page;
      await page.goto('/master/consignee', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
      await jsClick(page.locator('button:visible').filter({ hasText: /^\s*Tambah Consignee\s*$/ }).first()); await page.waitForTimeout(1200);
      await page.locator("input[placeholder='Masukkan Nama Consignee']").fill(`${TAG} Consignee`);
      await pickIn(page, page.locator('button:visible').filter({ hasText: /^\s*Pilih Provinsi\s*$/ }).first(), N.prov, TAG);
      await pickIn(page, page.locator('button:visible').filter({ hasText: /^\s*Pilih Kota\/Kab\.\s*$/ }).first(), KC, TAG);
      await page.locator("textarea[placeholder='Masukkan Alamat']").fill('Jl. QA consignee (data uji)').catch(() => undefined);
      await jsClick(page.locator('button:visible').filter({ hasText: /^\s*Simpan\s*$/ }).last());
      return { msgs: await msgs(page, 5000) };
    });
    await step(SH, 'M3 shipper: tambah waktu perjalanan (waktu1 -> waktu2)', async () => {
      const page = SH.page;
      await page.goto('/master/waktu-perjalanan/tambah', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
      await pickIn(page, page.locator('button:visible').filter({ hasText: /^\s*Pilih Kota\s*$/ }).first(), KW1, TAG);
      await pickIn(page, page.locator('button:visible').filter({ hasText: /^\s*Pilih Kota\s*$/ }).first(), KW2, TAG);
      await page.locator("input[placeholder='0']:visible").first().fill('7');
      await jsClick(page.locator('button:not(aside *):not(header *)').filter({ hasText: /^\s*Simpan\s*$/ }).last());
      return { msgs: await msgs(page, 5000), after: new URL(page.url()).pathname };
    });
    await step(A, 'M4 admin: tambah pelabuhan (kota pelabuhan)', async () => {
      const page = A.page;
      await page.goto('/master/pelabuhan/tambah', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
      await page.locator("input[placeholder='Masukkan UN Code']").fill(`QA${TAG.slice(-5)}`);
      await page.locator("input[placeholder='Masukan Nama Pelabuhan']").fill(`${TAG} Pelabuhan`);
      await pickIn(page, page.locator('button:visible').filter({ hasText: /^\s*Pilih Kota\/Kab\.\s*$/ }).first(), KP, TAG);
      await jsClick(page.locator('button:not(aside *):not(header *)').filter({ hasText: /^\s*Simpan\s*$/ }).last());
      return { msgs: await msgs(page, 5000), after: new URL(page.url()).pathname };
    });
    const look = async () => {
      const c = await apiGet(SH, 'consignees?page=1&limit=100'); const w = await apiGet(SH, 'waktu-perjalanan?page=1&limit=100'); const p = await apiGet(A, `pelabuhans?page=1&limit=100&name=${encodeURIComponent(TAG)}`);
      const pick = (r: any) => ((r.j?.data?.items ?? r.j?.data ?? []) as any[]).filter((x) => JSON.stringify(x).includes(TAG)).map((x) => JSON.stringify(x).slice(0, 400));
      return { consignee: { st: c.st, rows: pick(c) }, waktu: { st: w.st, rows: pick(w) }, pelabuhan: { st: p.st, rows: pick(p) } };
    };
    state.used = await look(); save();
    for (const k of [KC, KW1, KW2, KP]) await step(A, `M5 hapus kota (dipakai 1 master): ${k}`, () => hapusMaster('kota', k));
    await step(A, 'M5 hapus provinsi (punya kota)', () => hapusMaster('provinsi', N.prov));
    state.final = { KC: await findMaster('kota', KC), KW1: await findMaster('kota', KW1), KW2: await findMaster('kota', KW2), KP: await findMaster('kota', KP), prov: await findMaster('provinsi', N.prov) };
    state.afterDelete = await look(); save();
  }
  if (PHASE === 'mst2clean') {
    // after mstclean removed consignee/waktu/pelabuhan: the 4 kota + provinsi are now unused and must be deletable
    for (const k of ['Kota Consignee', 'Kota Waktu1', 'Kota Waktu2', 'Kota Pelabuhan']) if (await findMaster('kota', `${TAG} ${k}`)) await step(A, `MC2 hapus kota (sudah tidak dipakai): ${k}`, () => hapusMaster('kota', `${TAG} ${k}`));
    if (await findMaster('provinsi', N.prov)) await step(A, 'MC2 hapus provinsi (tanpa kota)', () => hapusMaster('provinsi', N.prov));
    state.final = { prov: await findMaster('provinsi', N.prov) }; save();
  }
  if (PHASE === 'mstclean') {
    const del = async (S: V2Session, url: string) => {
      const page = S.page;
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 3000);
      const found = await page.evaluate((tag) => { document.querySelectorAll('[data-qa-card]').forEach((e) => e.removeAttribute('data-qa-card')); const el = [...document.querySelectorAll('*')].find((e) => e.children.length === 0 && (e.textContent ?? '').includes(tag)); let p: HTMLElement | null = el ? (el as HTMLElement).parentElement : null; while (p && !(p.querySelectorAll('button').length >= 1 && p.getBoundingClientRect().width > 500)) p = p.parentElement; if (p) p.setAttribute('data-qa-card', '1'); return el ? (el.textContent ?? '').trim() : null; }, TAG);
      if (!found || !found.includes('QATEST')) return { found, note: 'baris QA tidak ditemukan' };
      const card = page.locator('[data-qa-card]');
      let b = card.locator('button').filter({ hasText: /Hapus/i }).first();
      if (!(await b.count())) b = card.locator('button[aria-label*=Hapus i], button[title*=Hapus i]').first();
      if (!(await b.count())) { await jsClick(card.locator('button').last()); await page.waitForTimeout(700); b = page.locator('[role=menuitem]:visible, button:visible').filter({ hasText: /Hapus/i }).first(); }
      if (!(await b.count())) return { found, buttons: await card.locator('button').allInnerTexts(), note: 'tombol hapus tidak ditemukan' };
      await jsClick(b); await page.waitForTimeout(900);
      await jsClick(page.locator('button:visible').filter({ hasText: /^\s*(Hapus|Ya|Ya, Hapus)\s*$/ }).last());
      return { found, msgs: await msgs(page, 4500) };
    };
    await step(SH, 'MC hapus consignee uji', () => del(SH, '/master/consignee'));
    await step(SH, 'MC hapus waktu perjalanan uji', () => del(SH, '/master/waktu-perjalanan'));
    await step(A, 'MC hapus pelabuhan uji', () => del(A, '/master/pelabuhan?name=' + encodeURIComponent(TAG)));
  }
  if (PHASE === 'kontrak') {
    await step(SH, 'K1 shipper: buat lelang kontrak FTL (kota QA)', () => createLelangKontrak());
    const kon = await apiGet(SH, 'lelang-kontrak?page=1&limit=50');
    state.kontrak = { st: kon.st, rows: ((kon.j?.data?.items ?? kon.j?.data ?? []) as any[]).filter((x) => JSON.stringify(x).includes(TAG)).map((x) => ({ id: x.id, no: x.noLelang, status: x.status })) };
    const lel = await apiGet(SH, 'lelang?page=1&limit=50&isKontrak=true');
    state.kontrakViaLelang = ((lel.j?.data?.items ?? lel.j?.data ?? []) as any[]).filter((x) => JSON.stringify(x).includes(TAG)).map((x) => ({ id: x.id, no: x.noLelang, status: x.status, isKontrak: x.isKontrak }));
    save();
  }
  if (PHASE === 'fclsetup') {
    const bukaAt = new Date(Date.now() + Number(process.env.PHB_BUKA_MIN ?? 10) * 60e3);
    state.bukaAt = bukaAt.toISOString();
    if (!process.env.PHB_SKIP_MASTERS) await step(A, 'F1 admin: tambah provinsi + 2 kota + pelayaran', async () => ({
      prov: await tambahMaster('provinsi', [N.prov]), asal: await tambahMaster('kota', [N.asal], N.prov), tujuan: await tambahMaster('kota', [N.tujuan], N.prov), pel: await tambahMaster('pelayaran', [N.pelayaran]) }));
    await step(A, 'F1 admin: aktifkan sementara kontainer 20 DRY', () => setKontainerStatus('20 DRY', 'Aktif'));
    await step(SH, 'F2 shipper: buat lelang FCL 1 jam (kota QA), undang transporter uji', () => createLelangFcl(bukaAt));
    if (!process.env.PHB_SKIP_KONTRAK) await step(SH, 'K1 shipper: buat lelang kontrak FTL (kota QA)', () => createLelangKontrak());
    const lel = await apiGet(SH, 'lelang?page=1&limit=50');
    state.fclLelang = ((lel.j?.data?.items ?? lel.j?.data ?? []) as any[]).filter((x) => JSON.stringify(x).includes(TAG)).map((x) => ({ id: x.id, no: x.noLelang, status: x.status, bukaAt: x.bukaAt, tutupAt: x.tutupAt, serviceType: x.serviceType }));
    const kon = await apiGet(SH, 'lelang-kontrak?page=1&limit=50');
    state.kontrak = { st: kon.st, rows: ((kon.j?.data?.items ?? kon.j?.data ?? []) as any[]).filter((x) => JSON.stringify(x).includes(TAG)).map((x) => ({ id: x.id, no: x.noLelang, status: x.status })) };
    save();
  }
  if (PHASE === 'order') {
    await step(A, 'R2 admin: aktifkan sementara armada QATEST CDD Box', () => setArmadaStatus('Aktif'));
    try { await step(SH, 'R2 shipper: buat order FTL (kota QA + barang QA)', () => createOrder()); }
    finally { await step(A, 'R2 admin: nonaktifkan lagi armada QATEST CDD Box', () => setArmadaStatus('Tidak Aktif')); }
    state.usage = await findLelangOrder(); save();
  }
  if (PHASE === 'kemprobe') {
    // QC-077 recheck (5 Dec), READ ONLY: QA kemasan leftovers, barang that use them, orders that contain them.
    const kems: any[] = [];
    for (let pg = 1; pg <= 5; pg++) { const r = await apiGet(A, `kemasans?page=${pg}&limit=100`); const rows: any[] = r.j?.data ?? []; kems.push(...rows.filter((x) => /QATEST/.test(x.name))); if (rows.length < 100) break; }
    state.kemasans = [];
    for (const k of kems) (state.kemasans as any[]).push({ ...k, detail: (await apiGet(A, `kemasans/${k.id}`)).j?.data });
    const b = await apiGet(SH, 'barangs?page=1&limit=100');
    const brows: any[] = b.j?.data?.items ?? b.j?.data ?? [];
    state.barangs = { st: b.st, sample: JSON.stringify(brows[0] ?? null).slice(0, 800), qa: brows.filter((x) => JSON.stringify(x).includes('QATEST')) };
    const o = await apiGet(SH, 'order?page=1&limit=50');
    const orows: any[] = o.j?.data?.items ?? o.j?.data ?? [];
    const qaOrd = orows.filter((x) => JSON.stringify(x).includes('QATEST'));
    state.orders = [];
    for (const x of qaOrd.slice(0, 6)) { const dd = await apiGet(SH, `order/${x.id}`); (state.orders as any[]).push({ id: x.id, code: x.orderCode ?? x.kodeOrder ?? x.code, status: x.status, detailSt: dd.st, kemasanHits: JSON.stringify(dd.j ?? {}).match(/"[^"]*kemasan[^"]*":("[^"]*"|\{[^}]*\}|null)/gi)?.slice(0, 12), barangHits: JSON.stringify(dd.j ?? {}).match(/QATEST[^"]{0,60}/g)?.slice(0, 12) }); }
    save();
  }
  if (PHASE === 'baranginspect') {
    // READ ONLY: look at Master Barang list + edit form for the QA barang (no Simpan).
    const page = SH.page;
    await page.goto('/master/barang', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
    const row = page.locator('table tbody tr').filter({ hasText: `${TAG} Barang` }).first();
    state.list = { url: new URL(page.url()).pathname, rowFound: await row.count(), rowText: (await row.textContent().catch(() => ''))?.replace(/\s+/g, ' '), rowButtons: await row.locator('button, a').evaluateAll((els) => els.map((e) => ({ t: (e.textContent ?? '').trim(), aria: e.getAttribute('aria-label'), title: e.getAttribute('title'), href: e.getAttribute('href') }))).catch(() => []) };
    await page.screenshot({ path: path.join(DIR, 'baranginspect-list.png'), fullPage: true });
    const eb = row.locator('button, a').filter({ hasText: /Edit/i }).first();
    const eb2 = row.locator('[aria-label*=Edit i], [title*=Edit i]').first();
    if (await eb.count()) await jsClick(eb); else if (await eb2.count()) await jsClick(eb2);
    await settle(page, 2500);
    state.edit = { url: new URL(page.url()).pathname, body: (await page.locator('main, body').first().innerText()).replace(/\s+/g, ' ').slice(0, 1500), buttons: await page.locator('button:visible:not(aside *)').evaluateAll((els) => els.map((e) => (e.textContent ?? '').trim()).filter(Boolean).slice(0, 30)) };
    await page.screenshot({ path: path.join(DIR, 'baranginspect-edit.png'), fullPage: true });
    save();
  }
  if (PHASE === 'kemcheck') {
    // QC-077 recheck 5 Dec (user: "cek lagi jika dilakukan edit apakah mempengaruhi data yang berelasi"). QA leftovers only:
    // kemasan `${TAG} Kemasan` <- barang `${TAG} Barang` <- order KEM_ORDER. Everything is restored at the end.
    const K = N.kemasan; const KU = `${K} Ubah`; const K2 = process.env.KEM_OTHER ?? 'QATEST202612021019R Kemasan';
    const ORD = process.env.KEM_ORDER ?? '93d7e0c2-a078-4b58-98d4-0aaa45fa2e77';
    const snaps: Record<string, unknown> = {}; state.snaps = snaps;
    const snap = async (label: string) => {
      const km = (await findMaster('kemasan', K)) ?? (await findMaster('kemasan', KU));
      const kd = km ? (await apiGet(A, `kemasans/${km.id}`)).j?.data : undefined;
      const b = await apiGet(SH, 'barangs?page=1&limit=100');
      const br = ((b.j?.data?.items ?? b.j?.data ?? []) as any[]).find((x) => x.name === N.barang);
      const o = await apiGet(SH, `order/${ORD}`);
      const ostr = JSON.stringify(o.j ?? {});
      const page = SH.page;
      await page.goto('/master/barang', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
      const rowText = ((await page.locator('table tbody tr').filter({ hasText: N.barang }).first().textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ');
      const od = await detailText('order', ORD);
      snaps[label] = { kemasan: km && { name: km.name, status: km.status, inUse: kd?.inUse, usedIn: kd?.usedIn }, barangApi: br && { kemasanId: br.kemasanId, kemasan: br.kemasan }, barangRow: rowText, orderApiKemasanName: ostr.match(/"kemasanName":"[^"]*"/g), orderPageShows: { [K]: od.shows.kemasan, [KU]: od.shows.kemasanRenamed } };
      save();
      await SH.page.screenshot({ path: path.join(DIR, `kemcheck-${label}-order.png`), fullPage: true }).catch(() => undefined);
    };
    const barangSetKemasan = async (from: string, to: string) => {
      const page = SH.page;
      await page.goto('/master/barang', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
      const row = page.locator('table tbody tr').filter({ hasText: N.barang }).first();
      if (!(await row.count())) throw new Error('QA barang row not found (safety stop)');
      await jsClick(row.locator('[aria-label="Edit data"]').first()); await page.waitForTimeout(1500);
      await pickIn(page, page.locator('button:visible:not(aside *)').filter({ hasText: new RegExp(`^\\s*${from}\\s*$`) }).last(), to, to.slice(0, 19));
      await jsClick(page.locator('button:visible:not(aside *)').filter({ hasText: /^\s*Simpan\s*$/ }).last());
      return { msgs: await msgs(page, 4500) };
    };
    const tambahBarangOptions = async () => {
      const page = SH.page;
      await page.goto('/master/barang/tambah', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
      await jsClick(page.getByRole('button', { name: 'Pilih Kemasan', exact: true }).first()); await page.waitForTimeout(700);
      const c = page.locator("input[placeholder^='Cari']:visible").last(); if (await c.count()) { await c.fill('QATEST'); await page.waitForTimeout(1500); }
      const opts = await page.locator('text=/QATEST\\d+\\w Kemasan/ >> visible=true').allTextContents();
      await page.screenshot({ path: path.join(DIR, 'kemcheck-tambahbarang-picker.png'), fullPage: true });
      await page.goto('/master/barang', { waitUntil: 'domcontentloaded' });
      return { options: opts.map((t) => t.trim()) };
    };

    await snap('0-awal');
    await step(A, 'K1 kemasan dipakai: coba ubah nama', () => editMaster('kemasan', K, { newName: KU }));
    await snap('1-setelah-coba-ubah-nama');
    const cur = async () => ((await findMaster('kemasan', KU)) ? KU : K);
    await step(A, 'K2 kemasan dipakai: status Tidak Aktif', async () => editMaster('kemasan', await cur(), { status: 'Tidak Aktif' }));
    await snap('2-kemasan-tidak-aktif');
    await step(SH, 'K2 shipper: pilihan kemasan di Tambah Barang', () => tambahBarangOptions());
    await step(A, 'K3 kemasan: status Aktif lagi', async () => editMaster('kemasan', await cur(), { status: 'Aktif' }));
    await step(SH, 'K4 shipper: barang QA pindah ke kemasan lain', async () => barangSetKemasan(await cur(), K2));
    await snap('4-barang-pindah-kemasan');
    await step(A, 'K5 kemasan tidak dipakai barang: ubah nama', async () => editMaster('kemasan', await cur(), { newName: KU }));
    await snap('5-setelah-ubah-nama');
    // restore
    if ((await cur()) === KU) await step(A, 'K6 pulihkan: nama kemasan kembali', () => editMaster('kemasan', KU, { newName: K }));
    await step(SH, 'K6 pulihkan: barang QA kembali ke kemasan QA', () => barangSetKemasan(K2, K));
    await snap('6-akhir');
  }
  if (PHASE === 'pelrename') {
    // QC-076 7 Dec (user "boleh jalankan saja"): rename the QA pelayaran used by QA FCL order, check order API/page, revert.
    const P = N.pelayaran; const PU = `${P} Ubah`;
    const ORD = process.env.PEL_ORDER ?? 'a30bd0c7-3775-4d84-ad0e-5950c3147d92';
    const snaps: Record<string, unknown> = {}; state.snaps = snaps;
    const snap = async (label: string) => {
      const pm = (await findMaster('pelayaran', P)) ?? (await findMaster('pelayaran', PU));
      const o = await apiGet(SH, `order/${ORD}`);
      const ostr = JSON.stringify(o.j ?? {});
      const page = SH.page;
      await page.goto(`/order/${ORD}`, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 4000);
      const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
      const ao = await apiGet(A, `order/${ORD}`);
      snaps[label] = {
        master: pm && { id: pm.id, name: pm.name, status: pm.status },
        orderApiStatus: o.st, orderApiPelayaran: ostr.match(/"pelayaran[A-Za-z]*":("[^"]*"|null)/g),
        adminApiStatus: ao.st, adminApiPelayaran: JSON.stringify(ao.j ?? {}).match(/"pelayaran[A-Za-z]*":("[^"]*"|null)/g),
        pageShowsOld: body.includes(P) && !body.includes(PU), pageShowsNew: body.includes(PU),
        pageSnippet: (body.match(new RegExp(`.{0,80}${TAG} Pelayaran.{0,40}`)) ?? [''])[0],
      };
      save();
      await page.screenshot({ path: path.join(DIR, `pelrename-${label}-order.png`), fullPage: true }).catch(() => undefined);
    };
    await snap('0-awal');
    if (!(await findMaster('pelayaran', P))) throw new Error('QA pelayaran not found (safety stop)');
    await step(A, 'PR1 pelayaran dipakai order FCL: ubah nama', () => editMaster('pelayaran', P, { newName: PU }));
    await snap('1-setelah-ubah-nama');
    if (await findMaster('pelayaran', PU)) await step(A, 'PR2 pulihkan nama pelayaran', () => editMaster('pelayaran', PU, { newName: P }));
    await snap('2-akhir');
    if (process.env.PEL_STATUS === '1') {
      await step(A, 'PR3 pelayaran dipakai: status Tidak Aktif', () => editMaster('pelayaran', P, { status: 'Tidak Aktif' }));
      await snap('3-setelah-nonaktif');
      const pm = await findMaster('pelayaran', P);
      if (pm && pm.status === false) await step(A, 'PR4 pulihkan status Aktif', () => editMaster('pelayaran', P, { status: 'Aktif' }));
      await snap('4-akhir-status');
    }
  }
  if (PHASE === 'all' || PHASE === 'try') {
    if (!state.masters) state.masters = { prov: await findMaster('provinsi', N.prov), asal: await findMaster('kota', N.asal), tujuan: await findMaster('kota', N.tujuan), kemasan: await findMaster('kemasan', N.kemasan), pelayaran: await findMaster('pelayaran', N.pelayaran) };
    if (!state.usage) state.usage = await findLelangOrder();
    // ---------------- phase 3: try rename / nonaktif / hapus on used masters
    await step(A, 'R3 kota asal: ubah nama', () => editMaster('kota', N.asal, { newName: `${N.asal} Ubah` }));
    await step(A, 'R3 provinsi: ubah nama', () => editMaster('provinsi', N.prov, { newName: `${N.prov} Ubah` }));
    await step(A, 'R3 kemasan: ubah nama', () => editMaster('kemasan', N.kemasan, { newName: `${N.kemasan} Ubah` }));
    state.afterRename = { prov: await findMaster('provinsi', `${N.prov} Ubah`) ?? await findMaster('provinsi', N.prov), asal: await findMaster('kota', `${N.asal} Ubah`) ?? await findMaster('kota', N.asal), kemasan: await findMaster('kemasan', `${N.kemasan} Ubah`) ?? await findMaster('kemasan', N.kemasan) };
    save();
    // ---------------- phase 4: what do lelang/order show now
    const u = state.usage as any;
    const lel = u?.lelang?.items?.[0]; const ord = u?.order?.items?.[0];
    if (lel?.id) await step(SH, 'R4 detail lelang setelah ubah nama', () => detailText('lelang', lel.id));
    if (ord?.id) await step(SH, 'R4 detail order setelah ubah nama', () => detailText('order', ord.id));
    const curAsal = (state.afterRename as any)?.asal?.name ?? N.asal;
    const curProv = (state.afterRename as any)?.prov?.name ?? N.prov;
    const curKem = (state.afterRename as any)?.kemasan?.name ?? N.kemasan;
    await step(A, 'R3 kota tujuan: nonaktifkan', () => editMaster('kota', N.tujuan, { status: 'Tidak Aktif' }));
    await step(A, 'R3 kota tujuan: aktifkan lagi', () => editMaster('kota', N.tujuan, { status: 'Aktif' }));
    await step(A, 'R3 kemasan: nonaktifkan', () => editMaster('kemasan', curKem, { status: 'Tidak Aktif' }));
    await step(A, 'R3 kemasan: aktifkan lagi', () => editMaster('kemasan', curKem, { status: 'Aktif' }));
    await step(A, 'R3 kota asal: hapus', () => hapusMaster('kota', curAsal));
    await step(A, 'R3 kota tujuan: hapus', () => hapusMaster('kota', N.tujuan));
    await step(A, 'R3 provinsi: hapus', () => hapusMaster('provinsi', curProv));
    await step(A, 'R3 kemasan: hapus', () => hapusMaster('kemasan', curKem));
    state.final = { prov: await findMaster('provinsi', curProv), asal: await findMaster('kota', curAsal), tujuan: await findMaster('kota', N.tujuan), kemasan: await findMaster('kemasan', curKem), pelayaran: await findMaster('pelayaran', N.pelayaran) };
    if (lel?.id) await step(SH, 'R4 detail lelang setelah percobaan hapus', () => detailText('lelang', lel.id));
    if (ord?.id) await step(SH, 'R4 detail order setelah percobaan hapus', () => detailText('order', ord.id));
  }
  state.allWrites = [...A.writes, ...SH.writes].filter((w) => !/client-error/.test(w.path)).map((w) => `${w.method} ${w.path} ${w.status}`);
  save();
  await A.close(); await SH.close();
  declareStatus(info, 'PASSED', 'discovery (writes on staging, QA data only)');
});
