import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getConfig } from '../../src/config/env';

/**
 * PHB-MASTER-LOGO4MB (WRITES on STAGING; user approval 2026-12-07 "1. YA 2. YA 3. YA"): recheck QC-079.
 * Tambah Pelayaran with logo 4 MiB - 1 / exactly 4 MiB / 4 MiB + 1 byte; records the inline message before Simpan,
 * the messages after Simpan and POST /api/pelayarans/bulk status + response. Also greps the frontend JS bundle for the
 * client-side size constant. Only rows whose name starts with "QATEST Logo 4MB" are deleted at the end.
 * Output: data/extracts/phb-master/logo4mb.json + screenshots logo4mb-*.png
 */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
const FILES = path.resolve(__dirname, '../../data/qa-files');
const PREFIX = 'QATEST Logo 4MB';
const CASES = [
  { name: 'QATEST Logo 4MB', file: 'logo-4mb-exact.png' },
  { name: 'QATEST Logo 4MB+1', file: 'logo-4mb-plus1.png' },
  { name: 'QATEST Logo 4MB-1', file: 'logo-4mb-minus1.png' },
];
const OUT = path.join(DIR, 'logo4mb.json');
let S: V2Session;
const log: Array<Record<string, unknown>> = [];
const save = (extra: Record<string, unknown> = {}) => fs.writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), ...extra, log }, null, 1));
const isQa = (n: string) => n.startsWith(PREFIX);

async function msgs(page: Page, ms = 4000): Promise<string[]> {
  const all = new Set<string>(); const end = Date.now() + ms;
  while (Date.now() < end) {
    for (const t of await page.evaluate(() => [...document.querySelectorAll('[role=alert], [data-sonner-toast], [class*=toast], [class*=error], [class*=text-red], p, span')]
      .filter((e) => !e.closest('aside, header, table'))
      .map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim())
      .filter((t) => t && t.length < 220 && /berhasil|gagal|wajib|harus|maksimal|maksimum|format|tidak valid|melebihi|ukuran|terlalu/i.test(t)))) all.add(t);
    await page.waitForTimeout(300);
  }
  return [...all];
}
async function apiGet(p: string): Promise<any> {
  const api = getConfig().apiBaseUrl.replace(/\/$/, '');
  return S.page.evaluate(async ({ u, auth }) => { const r = await fetch(u, { method: 'GET', headers: auth ? { Authorization: auth } : {} }); return { st: r.status, j: await r.json().catch(() => null) }; }, { u: `${api}/${p}`, auth: S.authHeader() });
}
async function qaRows(): Promise<any[]> {
  const out: any[] = [];
  for (let pg = 1; pg <= 20; pg++) { const r = await apiGet(`pelayarans?page=${pg}&limit=100`); const rows: any[] = r.j?.data ?? []; out.push(...rows); if (rows.length < 100) break; }
  return out.filter((x) => isQa(String(x.name ?? ''))).map((x) => ({ id: x.id, name: x.name, status: x.status, logoUrl: x.logoUrl }));
}
async function shot(tag: string) { await S.page.screenshot({ path: path.join(DIR, `logo4mb-${tag}.png`), fullPage: true }).catch(() => undefined); }

async function tambah(c: { name: string; file: string }, i: number) {
  const rec: Record<string, unknown> = { step: `tambah ${c.name}`, file: c.file, bytes: fs.statSync(path.join(FILES, c.file)).size };
  const w0 = S.writes.length;
  await S.page.goto('/master/pelayaran/tambah', { waitUntil: 'domcontentloaded' }); await settle(S.page, 1800);
  await S.page.getByPlaceholder(/^Masukkan Nama Pelayaran$/i).first().fill(c.name);
  await S.page.locator('input[type=file]:not([accept*=xls])').first().setInputFiles(path.join(FILES, c.file));
  await S.page.waitForTimeout(1200);
  rec.fileInputAccept = await S.page.locator('input[type=file]:not([accept*=xls])').first().getAttribute('accept');
  rec.fileInputHasFile = await S.page.locator('input[type=file]:not([accept*=xls])').first().evaluate((e) => (e as HTMLInputElement).files?.length ?? 0);
  rec.preMsgs = await msgs(S.page, 1500);
  rec.fileNameShown = await S.page.evaluate((f) => document.body.innerText.includes(f), c.file);
  await shot(`${i}-pre`);
  await S.page.locator('button:not(aside *):not(header *)').filter({ hasText: /^\s*Simpan\s*$/ }).last().click();
  rec.postMsgs = await msgs(S.page, 5000);
  rec.after = new URL(S.page.url()).pathname;
  await shot(`${i}-post`);
  rec.writes = S.writes.slice(w0).map((w) => ({ m: w.method, p: w.path, st: w.status, body: (w.body ?? '').replace(/\r?\n/g, ' ').slice(0, 400), resp: (w.response ?? '').slice(0, 400) }));
  rec.savedRow = (await qaRows()).filter((r) => r.name === c.name);
  log.push(rec); save();
}

async function hapus(name: string) {
  const rec: Record<string, unknown> = { step: `hapus ${name}` }; const w0 = S.writes.length;
  await S.page.goto('/master/pelayaran', { waitUntil: 'domcontentloaded' }); await settle(S.page, 1800);
  const ter = S.page.locator('button:not(aside *)').filter({ hasText: /^\s*Terapkan\s*$/ }).first();
  if (!(await ter.isVisible().catch(() => false))) { await S.page.locator('button:not(aside *)').filter({ hasText: /^\s*Filter\s*$/ }).first().evaluate((e) => (e as HTMLElement).click()); await S.page.waitForTimeout(800); }
  await S.page.getByPlaceholder(/Masukkan Nama Pelayaran/i).first().fill(name);
  await ter.evaluate((e) => (e as HTMLElement).click()); await settle(S.page, 1500);
  const row = S.page.locator('table tbody tr').filter({ has: S.page.locator('td', { hasText: new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`) }) }).first();
  const txt = (await row.textContent({ timeout: 8000 }).catch(() => '')) ?? '';
  if (!txt.includes(PREFIX)) { rec.error = 'row not found / not QA (safety stop)'; log.push(rec); save(); return; }
  const btn = row.locator('button').filter({ hasText: /Hapus/i }).first();
  await ((await btn.count()) ? btn : row.locator('button[aria-label*=Hapus i], button[title*=Hapus i]').first()).click();
  await S.page.waitForTimeout(900);
  await S.page.locator('button:visible').filter({ hasText: /^\s*Hapus\s*$/ }).last().click();
  rec.msgs = await msgs(S.page, 3500);
  rec.writes = S.writes.slice(w0).map((w) => ({ m: w.method, p: w.path, st: w.status, resp: (w.response ?? '').slice(0, 200) }));
  log.push(rec); save();
}

test('PHB-MASTER-LOGO4MB', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-LOGO4MB', { module: 'QC-079 recheck: batas logo 4MB layar vs server', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.setTimeout(20 * 60_000);
  for (const c of CASES) if (!fs.existsSync(path.join(FILES, c.file))) block(info, `missing ${c.file}`);
  const s = await openV2Session(browser, 'platform_admin', { writes: true });
  if ('error' in s) block(info, s.error);
  S = s as V2Session;
  if (!S.loginOk) block(info, 'login failed');
  await settle(S.page, 1500);
  log.push({ step: 'sisa QA sebelum mulai', result: await qaRows() }); save();
  try {
    // client-side constant from the loaded JS chunks (GET of the app's own static files)
    await S.page.goto('/master/pelayaran/tambah', { waitUntil: 'domcontentloaded' }); await settle(S.page, 2000);
    const srcs = await S.page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).filter((u) => /\.js(\?|$)/.test(u) && u.startsWith(location.origin)));
    const hits: string[] = [];
    for (const u of srcs) {
      const body: string = await S.page.evaluate(async (x) => (await fetch(x)).text(), u).catch(() => '');
      for (const m of body.matchAll(/.{0,160}(4194304|4\s*\*\s*1024\s*\*\s*1024|4e6|4000000|Ukuran file maksimum).{0,160}/g)) hits.push(`${u.split('/').pop()}: ${m[0]}`);
    }
    log.push({ step: 'konstanta di JS', chunks: srcs.length, hits: hits.slice(0, 20) }); save();
    for (let i = 0; i < CASES.length; i++) await tambah(CASES[i], i + 1);
  } finally {
    for (const r of await qaRows()) await hapus(r.name);
    save({ leftover: await qaRows(), allWrites: S.writes.map((w) => `${w.method} ${w.path} ${w.status}`) });
    await S.close();
  }
  declareStatus(info, 'PASSED', 'discovery QC-079 recheck (staging writes, QA rows only)');
});
