import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getConfig } from '../../src/config/env';

/**
 * PHB-MASTER-QC070 (WRITES on STAGING, user approval 2026-12-07 "lanjutkan"): retest QC-070.
 * Inactive provinsi must not appear in admin Tambah Kota > Pilih Provinsi (with and without kota); kota keep status;
 * Edit Kota still shows the provinsi; re-activated provinsi appears again. Cleanup in finally (kota first, then provinsi).
 * Only rows whose name EXACTLY equals one of the names below are edited/deleted. Output qc070.json + qc070-*.png
 */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
const P_AKTIF = 'QATEST Prov Aktif';
const P_NON = 'QATEST Prov Nonaktif';
const K_A = 'QATEST Kota A';
const K_B = 'QATEST Kota B';
const OWN = new Set([P_AKTIF, P_NON, K_A, K_B]);
const API: Record<string, string> = { provinsi: 'provinces', kota: 'city' };
const FILTER_PH: Record<string, RegExp> = { provinsi: /Masukkan Provinsi/i, kota: /Masukkan nama kota/i };
const log: Array<Record<string, unknown>> = [];
const state: Record<string, unknown> = {};
const OUT = path.join(DIR, 'qc070.json');
const save = () => fs.writeFileSync(OUT, JSON.stringify({ ...state, at: new Date().toISOString(), log }, null, 1));
let A: V2Session;
const provReqs: Array<{ url: string; status: number; names: string[] }> = [];
const jsClick = (l: Locator) => l.evaluate((e) => (e as HTMLElement).click());

async function msgs(page: Page, ms = 4000): Promise<string[]> {
  const all = new Set<string>(); const end = Date.now() + ms;
  while (Date.now() < end) {
    for (const t of await page.evaluate(() => [...document.querySelectorAll('[role=alert], [data-sonner-toast], [class*=toast], [class*=error], [class*=text-red], p, span, h4')]
      .filter((e) => !e.closest('aside, header, table'))
      .map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim())
      .filter((t) => t && t.length < 240 && /berhasil|gagal|sudah|wajib|harus|tidak dapat|tidak bisa|digunakan|dipakai|error|yakin/i.test(t)))) all.add(t);
    await page.waitForTimeout(300);
  }
  return [...all].slice(0, 15);
}
async function step<T>(name: string, fn: () => Promise<T>): Promise<T | undefined> {
  const w0 = A.writes.length; const r0 = provReqs.length; const rec: Record<string, unknown> = { step: name };
  try { const r = await fn(); if (r !== undefined) rec.result = r; } catch (e) { rec.error = String(e).slice(0, 400); }
  await A.page.waitForTimeout(600);
  rec.writes = A.writes.slice(w0).filter((w) => !/client-error/.test(w.path)).map((w) => ({ m: w.method, p: w.path, st: w.status, body: (w.body ?? '').slice(0, 400), resp: (w.response ?? '').replace(/"stack":"[^"]*"/g, '"stack":"…"').slice(0, 400) }));
  const pr = provReqs.slice(r0); if (pr.length) rec.provinceGets = pr;
  log.push(rec); save();
  await A.page.screenshot({ path: path.join(DIR, `qc070-${String(log.length).padStart(2, '0')}-${name.replace(/[^\w]+/g, '-').slice(0, 60)}.png`), fullPage: true }).catch(() => undefined);
  return rec.result as T | undefined;
}
async function apiGet(p: string): Promise<any> {
  const api = getConfig().apiBaseUrl.replace(/\/$/, '');
  return A.page.evaluate(async ({ u, auth }) => {
    const r = await fetch(u, { method: 'GET', headers: auth ? { Authorization: auth } : {} });
    return { st: r.status, j: await r.json().catch(() => null) };
  }, { u: `${api}/${p}`, auth: A.authHeader() });
}
async function findAll(m: string, pred: (x: any) => boolean): Promise<any[]> {
  const hits: any[] = [];
  for (let pg = 1; pg <= 10; pg++) {
    const r = await apiGet(`${API[m]}?page=${pg}&limit=100`);
    const rows: any[] = r.j?.data ?? [];
    hits.push(...rows.filter(pred));
    if (rows.length < 100) break;
  }
  return hits;
}
const brief = (x: any) => x && ({ id: x.id, name: x.name, status: x.status ?? x.isActive, provinceId: x.provinceId ?? x.province?.id, provinceName: x.provinceName ?? x.province?.name });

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
async function filterList(m: string, q: string): Promise<string[]> {
  const page = A.page;
  await page.goto(`/master/${m}`, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 1800);
  await page.locator('table tbody tr').first().waitFor({ timeout: 30_000 }).catch(() => undefined);
  const ter = page.locator('button:not(aside *)').filter({ hasText: /^\s*Terapkan\s*$/ }).first();
  if (!(await ter.isVisible().catch(() => false))) { await jsClick(page.locator('button:not(aside *)').filter({ hasText: /^\s*Filter\s*$/ }).first()); await page.waitForTimeout(800); }
  await page.getByPlaceholder(FILTER_PH[m]).first().fill(q);
  await jsClick(ter); await settle(page, 2000);
  return page.locator('table tbody tr').evaluateAll((rs) => rs.map((r) => (r.textContent ?? '').replace(/\s+/g, ' ').trim()));
}
async function ownRow(m: string, name: string): Promise<Locator> {
  await filterList(m, name);
  const rows = A.page.locator('table tbody tr');
  const n = await rows.count();
  for (let i = 0; i < n; i++) {
    const cells = await rows.nth(i).locator('td').evaluateAll((td) => td.map((c) => (c.textContent ?? '').trim()));
    if (cells.includes(name) && OWN.has(name)) return rows.nth(i);
  }
  throw new Error(`row with exact name "${name}" not found (safety stop)`);
}
async function rowStatus(m: string, q: string, names: string[]) {
  const rows = await filterList(m, q);
  const res: Record<string, string> = {};
  for (const nm of names) { const r = rows.find((t) => t.includes(nm)); res[nm] = r ? (/Tidak Aktif/.test(r) ? 'Tidak Aktif' : /Aktif/.test(r) ? 'Aktif' : `?? ${r}`) : 'NOT FOUND'; }
  return { rows, status: res };
}
async function setStatus(dlg: Locator, page: Page, status: 'Aktif' | 'Tidak Aktif') {
  const sel = dlg.locator('select').filter({ has: page.locator('option', { hasText: 'Tidak Aktif' }) }).first();
  if (await sel.count()) { await sel.selectOption({ label: status }); return 'select'; }
  await jsClick(dlg.locator('button').filter({ hasText: /^\s*(Aktif|Tidak Aktif|Pilih Status)\s*$/ }).first()); await page.waitForTimeout(600);
  await jsClick(page.locator('[role=option]:visible, li:visible').filter({ hasText: new RegExp(`^\\s*${status}\\s*$`) }).last()); await page.waitForTimeout(400);
  return 'dropdown';
}
/** After Simpan: if the "Apakah Anda yakin ingin mengubah master data ini?" popup appears, click its non-Batal button. */
async function confirmChange(page: Page, ms = 4000): Promise<string | undefined> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const txt = await page.evaluate(() => {
      const el = [...document.querySelectorAll('h1,h2,h3,h4,p,div,span')].find((e) => /Apakah Anda yakin/i.test(e.textContent ?? '') && e.children.length === 0 && (e as HTMLElement).offsetParent !== null);
      if (!el) return null;
      let p: HTMLElement | null = el.parentElement;
      while (p && !p.querySelector('button')) p = p.parentElement;
      p?.setAttribute('data-qa-confirm', '1');
      return (p?.textContent ?? el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 400);
    });
    if (txt) {
      const btn = page.locator('[data-qa-confirm] button:visible').filter({ hasNotText: /^\s*(Batal|Tidak|Kembali)\s*$/ }).last();
      if (await btn.count()) { await jsClick(btn); await page.waitForTimeout(1200); return txt; }
    }
    await page.waitForTimeout(250);
  }
  return undefined;
}
async function editProvStatus(name: string, status: 'Aktif' | 'Tidak Aktif') {
  const page = A.page;
  const row = await ownRow('provinsi', name);
  const btn = row.locator('button').filter({ hasText: /Edit/i }).first();
  await jsClick((await btn.count()) ? btn : row.locator('button[aria-label*=Edit i], button[title*=Edit i]').first());
  await page.waitForTimeout(1500);
  const dlg = await dialog(page);
  const dialogText = ((await dlg.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const how = await setStatus(dlg, page, status);
  await jsClick(dlg.locator('button').filter({ hasText: /^\s*Simpan\s*$/ }).last());
  const confirmPopup = await confirmChange(page);
  return { dialogText, how, confirmPopup: confirmPopup ?? null, msgs: await msgs(page, 4000) };
}
async function tambahProv() {
  const page = A.page;
  await page.goto('/master/provinsi/tambah', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2000);
  await page.getByPlaceholder(/^Masukkan Provinsi$/i).nth(0).fill(P_AKTIF);
  await jsClick(page.locator('button:not(aside *)').filter({ hasText: /Tambah Baris Input/ }).first()); await page.waitForTimeout(700);
  await page.getByPlaceholder(/^Masukkan Provinsi$/i).nth(1).fill(P_NON);
  await jsClick(page.locator('button:not(aside *):not(header *)').filter({ hasText: /^\s*Simpan\s*$/ }).last());
  return { msgs: await msgs(page, 4500), after: new URL(page.url()).pathname };
}
/** Tambah Kota > Pilih Provinsi > type 'QATEST Prov' > list visible option texts. Optionally pick one. */
async function openProvDropdown(pickName?: string) {
  const page = A.page;
  if (!/\/master\/kota\/tambah/.test(page.url())) { await page.goto('/master/kota/tambah', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2000); }
  const trig = page.locator('button:not(aside *):not(header *)').filter({ hasText: /^\s*Pilih Provinsi\s*$/ }).first();
  await jsClick(trig); await page.waitForTimeout(900);
  const cari = page.locator("input[placeholder^='Cari']:visible").last();
  const hasSearch = (await cari.count()) > 0;
  if (hasSearch) { await cari.pressSequentially('QATEST Prov', { delay: 30 }); await page.waitForTimeout(1800); }
  const options = await page.evaluate(() => [...document.querySelectorAll('li, [role=option], button, div, span')]
    .filter((e) => (e as HTMLElement).offsetParent !== null && e.children.length === 0 && !e.closest('aside, table'))
    .map((e) => (e.textContent ?? '').trim()).filter((t) => /QATEST/i.test(t)));
  const uniq = [...new Set(options)];
  await page.screenshot({ path: path.join(DIR, `qc070-dropdown-${Date.now()}.png`) }).catch(() => undefined);
  let picked: string | undefined;
  if (pickName) { await jsClick(page.locator(`text="${pickName}" >> visible=true`).last()); await page.waitForTimeout(600); picked = pickName; }
  return { hasSearch, options: uniq, aktifShown: uniq.includes(P_AKTIF), nonaktifShown: uniq.includes(P_NON), picked };
}
async function batal() {
  const page = A.page;
  await page.keyboard.press('Escape').catch(() => undefined); await page.waitForTimeout(400);
  const b = page.locator('button:visible:not(aside *)').filter({ hasText: /^\s*Batal\s*$/ }).last();
  if (await b.count()) { await jsClick(b); await page.waitForTimeout(1200); }
  return new URL(page.url()).pathname;
}
async function tambahKota() {
  const page = A.page;
  await page.goto('/master/kota/tambah', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2000);
  const dd1 = await openProvDropdown(P_AKTIF);
  await page.getByPlaceholder(/^Masukkan Kota$/i).nth(0).fill(K_A);
  await jsClick(page.locator('button:not(aside *)').filter({ hasText: /Tambah Baris Input/ }).first()); await page.waitForTimeout(700);
  const rowsProvTriggers = await page.locator('button:not(aside *):not(header *)').filter({ hasText: /^\s*Pilih Provinsi\s*$/ }).count();
  let dd2: unknown;
  if (rowsProvTriggers > 0) dd2 = await openProvDropdown(P_AKTIF); // per-row provinsi
  await page.getByPlaceholder(/^Masukkan Kota$/i).nth(1).fill(K_B);
  await page.screenshot({ path: path.join(DIR, 'qc070-tambah-kota-isi.png'), fullPage: true }).catch(() => undefined);
  await jsClick(page.locator('button:not(aside *):not(header *)').filter({ hasText: /^\s*Simpan\s*$/ }).last());
  return { dd1, dd2: dd2 ?? 'single provinsi for all rows', msgs: await msgs(page, 4500), after: new URL(page.url()).pathname };
}
async function editKotaView(name: string) {
  const page = A.page;
  const row = await ownRow('kota', name);
  const rowText = ((await row.textContent()) ?? '').replace(/\s+/g, ' ').trim();
  const btn = row.locator('button').filter({ hasText: /Edit/i }).first();
  await jsClick((await btn.count()) ? btn : row.locator('button[aria-label*=Edit i], button[title*=Edit i]').first());
  await page.waitForTimeout(2500);
  const dlg = await dialog(page);
  const dialogText = ((await dlg.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim().slice(0, 400);
  const controls = await dlg.evaluate((d) => [...d.querySelectorAll('button, input, select')].map((e) => {
    const el = e as HTMLInputElement; return { tag: e.tagName, ph: el.placeholder || undefined, value: el.value || undefined, text: e.tagName === 'BUTTON' ? (e.textContent ?? '').trim().slice(0, 60) : undefined };
  }));
  await page.screenshot({ path: path.join(DIR, 'qc070-edit-kota-a.png'), fullPage: true }).catch(() => undefined);
  const b = dlg.locator('button').filter({ hasText: /^\s*Batal\s*$/ }).last();
  if (await b.count()) await jsClick(b); else await page.keyboard.press('Escape');
  await page.waitForTimeout(800);
  return { rowText, dialogText, controls, provinsiShown: dialogText.includes(P_AKTIF) || controls.some((c) => c.text === P_AKTIF || c.value === P_AKTIF) };
}
async function hapus(m: string, name: string) {
  const page = A.page;
  const row = await ownRow(m, name);
  const btn = row.locator('button').filter({ hasText: /Hapus/i }).first();
  await jsClick((await btn.count()) ? btn : row.locator('button[aria-label*=Hapus i], button[title*=Hapus i]').first());
  await page.waitForTimeout(1000);
  const text = ((await (await dialog(page)).textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
  await jsClick(page.locator('button:visible').filter({ hasText: /^\s*Hapus\s*$/ }).last());
  return { confirmText: text.slice(0, 200), msgs: await msgs(page, 4000) };
}
const apiState = async () => ({
  prov: (await findAll('provinsi', (x) => x.name === P_AKTIF || x.name === P_NON)).map(brief),
  kota: (await findAll('kota', (x) => x.name === K_A || x.name === K_B)).map(brief),
});

test('PHB-MASTER-QC070', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-QC070', { module: 'QC-070 retest (writes staging)', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.setTimeout(20 * 60_000);
  const a = await openV2Session(browser, 'platform_admin', { writes: true }); if ('error' in a) block(info, a.error); A = a as V2Session;
  A.page.on('response', async (r) => {
    if (r.request().method() !== 'GET' || !/\/provinces/.test(new URL(r.url()).pathname)) return;
    const j = await r.json().catch(() => null); const rows: any[] = j?.data ?? [];
    provReqs.push({ url: new URL(r.url()).pathname + new URL(r.url()).search, status: r.status(), names: rows.map((x) => x.name).filter((n: string) => /QATEST/i.test(n ?? '')) });
  });

  const pre = await apiState(); state.pre = pre;
  if (pre.prov.length || pre.kota.length) { save(); await A.close(); block(info, `names already exist: ${JSON.stringify(pre)}`); }
  let created = false;
  try {
    // A
    await step('A2 tambah 2 provinsi', tambahProv); created = true;
    state.afterA2 = await apiState();
    await step('A3 nonaktifkan Prov Nonaktif', () => editProvStatus(P_NON, 'Tidak Aktif'));
    await step('A3 list status provinsi', () => rowStatus('provinsi', 'QATEST Prov', [P_AKTIF, P_NON]));
    // B
    await step('B4-5 dropdown Tambah Kota (Nonaktif tanpa kota)', () => openProvDropdown());
    await step('B6 batal', batal);
    // C
    await step('C7 tambah Kota A+B di Prov Aktif', tambahKota);
    state.afterC7 = await apiState();
    await step('C8 nonaktifkan Prov Aktif (punya kota)', () => editProvStatus(P_AKTIF, 'Tidak Aktif'));
    await step('C8 list status provinsi', () => rowStatus('provinsi', 'QATEST Prov', [P_AKTIF, P_NON]));
    await step('C9 list status kota', () => rowStatus('kota', 'QATEST Kota', [K_A, K_B]));
    state.afterC8 = await apiState();
    await step('C10 dropdown Tambah Kota (Prov Aktif sudah nonaktif)', () => openProvDropdown());
    await step('C10 batal', batal);
    await step('C11 edit Kota A lihat provinsi', () => editKotaView(K_A));
    await step('C12 aktifkan lagi Prov Aktif', () => editProvStatus(P_AKTIF, 'Aktif'));
    await step('C12 list status provinsi', () => rowStatus('provinsi', 'QATEST Prov', [P_AKTIF, P_NON]));
    await step('C12 dropdown Tambah Kota (setelah aktif lagi)', () => openProvDropdown());
    await step('C12 batal', batal);
    state.afterC12 = await apiState();
  } finally {
    if (created) {
      // D (each attempted independently)
      const now = await apiState();
      for (const k of now.kota) await step(`D13 hapus ${k.name}`, () => hapus('kota', k.name));
      for (const p of now.prov) await step(`D13 hapus ${p.name}`, () => hapus('provinsi', p.name));
      state.afterCleanup = await apiState();
    }
    state.allWrites = A.writes.filter((w) => !/client-error/.test(w.path)).map((w) => `${w.method} ${w.path} ${w.status}`);
    save(); await A.close();
  }
  declareStatus(info, 'PASSED', 'discovery (writes on staging, QA data only)');
});
