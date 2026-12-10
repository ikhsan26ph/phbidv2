import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Page, Response } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import type { RoleKey } from '../../src/config/env';

/**
 * PHB-MASTER-USAGE (read-only, step 4): forms that use Provinsi / Kota / Kemasan / Pelayaran still load after
 * kecamatan/kelurahan removal. Forms are opened, dropdowns opened and counted, nothing is saved (read-only guard).
 * Also: Master Kota UI paging (all pages at 100/page) for duplicates/missing rows + search of 2 cities.
 * Output: data/extracts/phb-master/usage.json + screenshots.
 */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
const OUT = path.join(DIR, 'usage.json');
const LBL = /provinsi|kota|kab|asal|tujuan|kemasan|pelayaran|kecamatan|kelurahan|wilayah|pelabuhan|lokasi|alamat/i;

const FORMS: Array<{ role: RoleKey; start: string; open?: RegExp; name: string; tabs?: RegExp[] }> = [
  { role: 'shipper_a', start: '/order', open: /Buat Order/, name: 'shipper-buat-order', tabs: [/Darat/, /Laut/] },
  { role: 'shipper_a', start: '/lelang', open: /Buat Lelang/, name: 'shipper-buat-lelang', tabs: [/Darat/, /Laut/] },
  { role: 'shipper_a', start: '/lelang-kontrak', open: /Buat Lelang/, name: 'shipper-buat-lelang-kontrak', tabs: [/Darat/, /Laut/] },
  { role: 'shipper_a', start: '/master/consignee', open: /Tambah/, name: 'shipper-tambah-consignee' },
  { role: 'shipper_a', start: '/master/waktu-perjalanan', open: /Tambah/, name: 'shipper-tambah-waktu-perjalanan' },
  { role: 'platform_admin', start: '/master/pelabuhan', open: /Tambah/, name: 'admin-tambah-pelabuhan' },
  { role: 'platform_admin', start: '/master/consignee', open: /Tambah/, name: 'admin-tambah-consignee' },
  { role: 'platform_admin', start: '/manajemen-vendor', open: /Tambah/, name: 'admin-tambah-transporter' },
  { role: 'platform_admin', start: '/pengaturan-akun', open: /Tambah/, name: 'admin-tambah-akun' },
  { role: 'transporter', start: '/vendor-portal/penawaran', open: /Tambah|Buat/, name: 'transporter-penawaran' },
];

function rec(page: Page, sink: unknown[]) {
  const on = async (r: Response) => {
    const u = r.url();
    if (!u.includes('/api/') || /notifications|system\/status|auth\/|setting\/site|me\/organization|shipper-options/.test(u)) return;
    let total: unknown;
    try { const j = await r.json(); total = j?.meta?.totalData ?? (Array.isArray(j?.data) ? j.data.length : undefined); } catch { /* */ }
    sink.push({ m: r.request().method(), url: u.replace(/^https:\/\/[^/]+/, '').slice(0, 140), st: r.status(), total });
  };
  page.on('response', on);
  return () => page.off('response', on);
}

async function dropdowns(page: Page) {
  const res: Array<{ label: string; kind: string; n: number; sample: string[] }> = [];
  // native selects
  for (const s of await page.evaluate(() => [...document.querySelectorAll('select:not(header select)')].map((el) => {
    let lab = ''; let p: Element | null = el.parentElement;
    for (let i = 0; i < 4 && p && !lab; i++, p = p.parentElement) lab = (p.querySelector('label')?.textContent ?? '').trim();
    return { label: lab, opts: [...(el as HTMLSelectElement).options].map((o) => o.text.trim()) };
  }))) if (s.opts.length < 150 || LBL.test(s.label)) res.push({ label: s.label, kind: 'select', n: s.opts.length, sample: s.opts.slice(0, 6) });
  // comboboxes
  const combos = page.locator('[role=combobox]:not(aside *):not(header *)');
  const n = Math.min(await combos.count(), 25);
  for (let i = 0; i < n; i++) {
    const c = combos.nth(i);
    if (!(await c.isVisible().catch(() => false))) continue;
    const label = await c.evaluate((el) => {
      let p: Element | null = el.parentElement; let lab = '';
      for (let k = 0; k < 4 && p && !lab; k++, p = p.parentElement) lab = (p.querySelector('label')?.textContent ?? '').trim();
      return lab || (el.textContent ?? '').trim();
    }).catch(() => '');
    if (!LBL.test(label)) continue;
    await c.click({ timeout: 4000 }).catch(() => undefined);
    await page.waitForTimeout(1500);
    const opts = await page.locator('[role=option]').allInnerTexts().catch(() => []);
    res.push({ label, kind: 'combobox', n: opts.length, sample: opts.slice(0, 6) });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
  return res;
}

async function labels(page: Page) {
  return page.evaluate(() => [...document.querySelectorAll('label')].filter((l) => !l.closest('aside, header')).map((l) => (l.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean));
}

test('PHB-MASTER-USAGE', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-USAGE', { module: 'Spek PHB001-003: pemakaian master di form lain', layers: ['UI', 'API'], roles: ['platform_admin', 'shipper_a', 'transporter'] });
  test.setTimeout(45 * 60_000);
  fs.mkdirSync(DIR, { recursive: true });
  const out: Record<string, unknown> = { at: new Date().toISOString(), forms: [] as unknown[] };
  const sessions = new Map<RoleKey, V2Session>();
  const get = async (r: RoleKey) => {
    if (!sessions.has(r)) { const s = await openV2Session(browser, r); if ('error' in s) block(info, s.error); sessions.set(r, s as V2Session); }
    return sessions.get(r)!;
  };

  for (const f of FORMS) {
    const v = await get(f.role); const page = v.page;
    const apis: unknown[] = []; const stop = rec(page, apis);
    const r: Record<string, unknown> = { ...f, open: String(f.open), tabs: undefined };
    try {
      await page.goto(f.start, { waitUntil: 'domcontentloaded', timeout: 60_000 }); await settle(page, 2000);
      if (f.open) {
        const b = page.locator('button:not(aside *):not(header *), a:not(aside *):not(header *)').filter({ hasText: f.open }).first();
        r.opener = await b.count() ? 'found' : 'not found';
        if (await b.count()) { await b.click({ timeout: 8000 }).catch(() => undefined); await settle(page, 2500); }
      }
      r.url = new URL(page.url()).pathname;
      r.labels = await labels(page);
      r.dropdowns = await dropdowns(page);
      await page.screenshot({ path: path.join(DIR, `usage-${f.name}.png`), fullPage: true }).catch(() => undefined);
      const tabs: unknown[] = [];
      for (const t of f.tabs ?? []) {
        const tb = page.locator('button:not(aside *):not(header *), [role=tab], [role=radio], label').filter({ hasText: t }).first();
        if (!(await tb.count())) { tabs.push({ tab: String(t), found: false }); continue; }
        await tb.click({ timeout: 5000 }).catch(() => undefined); await page.waitForTimeout(2500);
        tabs.push({ tab: String(t), found: true, labels: await labels(page), dropdowns: await dropdowns(page) });
        await page.screenshot({ path: path.join(DIR, `usage-${f.name}-${String(t).replace(/\W/g, '')}.png`), fullPage: true }).catch(() => undefined);
      }
      r.tabs = tabs;
    } catch (e) { r.error = String(e).slice(0, 200); }
    stop(); r.apis = apis;
    r.apiErrors = (apis as Array<{ st: number }>).filter((a) => a.st >= 400);
    (out.forms as unknown[]).push(r);
    fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
  }

  // Master Kota paging in UI (100 per page) + search
  const a = await get('platform_admin'); const page = a.page;
  const kapis: Array<{ url: string }> = []; const stop = rec(page, kapis as unknown[]);
  await page.goto('/master/kota', { waitUntil: 'domcontentloaded' }); await settle(page, 2000);
  await page.locator('select:not(header select)').last().selectOption('100').catch(() => undefined);
  await settle(page, 2000);
  const names: string[] = [];
  for (let pg = 1; pg <= 8; pg++) {
    const rows = await page.evaluate(() => [...document.querySelectorAll('table tbody tr')].map((r) => [...r.querySelectorAll('td')].map((c) => (c.textContent ?? '').trim())).filter((c) => c.length > 2).map((c) => `${c[1]}|${c[2]}`));
    names.push(...rows);
    const next = page.locator('button:not(aside *)').filter({ hasText: new RegExp(`^${pg + 1}$`) }).first();
    if (!(await next.count())) break;
    await next.click().catch(() => undefined); await settle(page, 1500);
  }
  const seen = new Map<string, number>(); for (const n of names) seen.set(n, (seen.get(n) ?? 0) + 1);
  out.kotaPaging = { rows: names.length, unique: seen.size, duplicates: [...seen].filter(([, c]) => c > 1).map(([n, c]) => `${n} x${c}`), hasKolakaUtara: names.some((n) => n.startsWith('Kab. Kolaka Utara|')), hasBanyuwangi: names.some((n) => n.startsWith('Kab. Banyuwangi|')), apiUrls: [...new Set(kapis.map((x) => x.url))].filter((u) => /\/city/.test(u)) };
  // search
  const search: Record<string, unknown> = {};
  for (const q of ['Kolaka Utara', 'Banyuwangi']) {
    await page.goto('/master/kota', { waitUntil: 'domcontentloaded' }); await settle(page, 1500);
    const flt = page.locator('button:not(aside *)').filter({ hasText: /^\s*Filter\s*$/ }).first();
    if (await flt.isVisible().catch(() => false)) { const inp = page.locator('input[placeholder*="nama kota" i]').first(); if (!(await inp.isVisible().catch(() => false))) await flt.click().catch(() => undefined); }
    const inp = page.locator('input[placeholder*="nama kota" i]').first();
    await inp.fill(q).catch(() => undefined); await inp.press('Enter').catch(() => undefined); await settle(page, 2000);
    search[q] = await page.evaluate(() => [...document.querySelectorAll('table tbody tr')].map((r) => (r.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean));
  }
  out.kotaSearch = search;
  stop();
  out.kotaApi = [...new Set(kapis.map((x) => x.url))].filter((u) => /\/city/.test(u)).slice(-6);
  out.writes = [...sessions.values()].flatMap((s) => s.writes.map((w) => `${s.role} ${w.method} ${w.path}`));
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
  for (const s of sessions.values()) await s.close();
  declareStatus(info, 'PASSED', 'discovery');
});
