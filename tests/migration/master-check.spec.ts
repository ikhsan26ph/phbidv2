import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import type { RoleKey } from '../../src/config/env';

/**
 * STEP8-MASTER-CHECK (read-only, user plan step 8, approved 27 Nov "lanjutkan"). For each row of step8-sampel.csv:
 * find it in the V2 list through the page's own filter (typed text + Terapkan/Enter = GET list query), then open
 * its detail where the page has one (Detail / Lihat detail). Never clicks Edit / Hapus / status toggles.
 * Small lists ("BANDING PENUH"): the page is opened and its list must load without errors.
 * Output: data/extracts/master-check.json
 */
const DIR = path.resolve(__dirname, '..', '..', 'data', 'extracts');
const ONLY = (process.env.MASTER_NO ?? '').split(',').filter(Boolean);
type Row = Record<string, string>;
function readCsv(file: string): Row[] {
  const [head, ...lines] = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/);
  const split = (l: string) => { const o: string[] = []; let c = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { o.push(c); c = ''; } else c += ch; } o.push(c); return o; };
  const h = split(head);
  return lines.map((l) => Object.fromEntries(split(l).map((x, i) => [h[i], x])));
}
const FULL: Record<string, string[]> = {
  Kemasan: ['/master/kemasan'], Pelabuhan: ['/master/pelabuhan'], Pelayaran: ['/master/pelayaran'], 'Jenis kontainer': ['/master/jenis-kontainer', '/master/kontainer'],
  'Jenis kendaraan/armada': ['/master/jenis-armada', '/master/armada'], Bank: ['/master/bank'], 'Sub user admin': ['/pengaturan-akun'], Consignee: ['/master/consignee'],
  'Waktu perjalanan': ['/master/waktu-perjalanan'], Unit: ['/master/unit'],
};

async function filterList(page: Page, listPath: string, placeholder: RegExp, value: string) {
  await page.goto(listPath, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
  await settle(page, 2500);
  const findBox = async () => { for (const i of await page.locator('input').filter({ visible: true }).all()) { if (placeholder.test((await i.getAttribute('placeholder')) ?? '')) return i; } return null; };
  let box = await findBox();
  if (!box) { await page.getByRole('button', { name: /^Filter\b/ }).first().click({ timeout: 5000 }).catch(() => undefined); await page.waitForTimeout(1000); box = await findBox(); }
  if (!box) return { ok: false, how: `kolom ${placeholder} tidak ada` };
  await box.fill('');
  await box.fill(value);
  await page.waitForTimeout(700);
  await box.press('Enter').catch(() => undefined);
  await settle(page, 2500);
  return { ok: true, how: `filter ${placeholder} = ${value} + Enter di ${listPath}` };
}

test('STEP8-MASTER-CHECK', async ({ browser }, info) => {
  tagTest(info, 'STEP8-MASTER-CHECK', { module: 'Migrasi / step 8 master & akun', layers: ['UI'], roles: ['platform_admin', 'transporter', 'shipper_a'] });
  test.setTimeout(3 * 60 * 60_000);
  let rows = readCsv(path.join(DIR, 'step8-sampel.csv'));
  if (ONLY.length) rows = rows.filter((r) => ONLY.includes(r.no));
  const sessions: Partial<Record<RoleKey, V2Session>> = {};
  const sess = async (role: RoleKey) => { if (!sessions[role]) { const s = await openV2Session(browser, role); if ('error' in s) block(info, s.error); sessions[role] = s as V2Session; } return sessions[role]!; };
  const out: unknown[] = [];
  for (const r of rows) {
    const rec: Record<string, unknown> = { ...r };
    let role: RoleKey = 'platform_admin';
    let listPath = '', ph = /x^/, val = r.kunci, detail: 'aksi' | 'link' | 'lihat' | 'none' = 'none';
    const m = r.menu;
    if (m === 'Transporter') { listPath = '/manajemen-vendor'; ph = /Email/; detail = 'aksi'; }
    else if (m === 'Shipper') { listPath = '/master/barang'; }
    else if (m === 'Sub user') { role = /transporter/.test(r.variasi) ? 'transporter' : 'shipper_a'; listPath = role === 'transporter' ? '/vendor-portal/pengaturan-akun' : '/pengaturan-akun'; ph = /Email/; detail = 'lihat'; }
    else if (m === 'Sopir') { role = 'transporter'; listPath = '/vendor-portal/master/sopir'; ph = /Nama Sopir/; val = r.nama; detail = 'link'; }
    else if (m === 'Armada') { role = 'transporter'; listPath = '/vendor-portal/master/armada'; ph = /Polisi/; val = r.nama; detail = 'link'; }
    else if (m === 'Barang') { listPath = '/master/barang'; ph = /Nama Barang/; val = r.nama; }
    else if (m === 'Consignee' && r.kunci) { listPath = '/master/consignee'; ph = /Consignee/; val = r.nama; }
    try {
      const v = await sess(role);
      const page = v.page;
      const f0 = v.failures.length;
      const errs: string[] = [];
      const pe = (e: Error) => errs.push(String(e).slice(0, 150));
      page.on('pageerror', pe);
      if (!r.kunci && FULL[m]) {
        const tried: unknown[] = [];
        for (const p of FULL[m]) {
          await page.goto(p, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
          await settle(page, 2500);
          const t = await page.locator('body').innerText();
          const notFound = /Halaman Tidak Tersedia|404|tidak ditemukan/i.test(t.slice(-3000));
          tried.push({ p, final: new URL(page.url()).pathname, notFound, rows: await page.locator('tbody tr').count(), info: (t.match(/Menampilkan[^\n]*/) ?? [''])[0], empty: /Tidak ada data/.test(t) });
          if (!notFound) break;
        }
        rec.page = tried;
      } else if (m === 'Shipper') {
        await page.goto('/master/barang', { waitUntil: 'domcontentloaded' }).catch(() => undefined);
        await settle(page, 2000);
        const t = await page.locator('body').innerText();
        const part = t.split('Bertindak untuk')[1]?.split('Admin')[0] ?? t;
        rec.diBertindakUntuk = part.split('\n').map((x) => x.trim().toLowerCase()).includes((r.nama || '').trim().toLowerCase());
      } else if (r.variasi.startsWith('TIDAK DITEMUKAN') && m === 'Transporter') {
        const fr = await filterList(page, listPath, ph, r.kunci);
        rec.list = { ...fr, found: (await page.getByText(r.kunci, { exact: false }).count()) > 0 };
        const fr2 = await filterList(page, listPath, /Nama Vendor/, r.nama);
        rec.byName = { ...fr2, rows: (await page.locator('tbody tr').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 5) };
      } else if (listPath) {
        if (role === 'transporter' && m === 'Sub user') {
          await page.goto(listPath, { waitUntil: 'domcontentloaded' }).catch(() => undefined);
          await settle(page, 2500);
          rec.list = { ok: true, how: `teks di ${listPath} (tanpa kolom filter)` };
        } else rec.list = await filterList(page, listPath, ph, val);
        const row = page.locator('tbody tr').filter({ hasText: new RegExp(val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*'), 'i') }).first();
        (rec.list as Record<string, unknown>).found = (await row.count()) > 0;
        rec.rowText = (await row.innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 300);
        if ((rec.list as Record<string, unknown>).found && detail !== 'none') {
          const before = page.url();
          if (detail === 'aksi') { await row.locator('button[title="Aksi"], button[aria-label="Aksi"]').first().click().catch(() => undefined); await page.getByText(/^Detail$/).filter({ visible: true }).first().click({ timeout: 8000 }).catch(() => undefined); }
          else if (detail === 'link') await row.locator('a', { hasText: /Detail/ }).or(row.locator('a[title="Detail"], a[aria-label="Detail"]')).first().click({ timeout: 8000 }).catch(async () => { await row.locator('a[href*="/master/"]').first().click().catch(() => undefined); });
          else await row.locator('button[title="Lihat detail"], button[aria-label="Lihat detail"]').first().click({ timeout: 8000 }).catch(() => undefined);
          await settle(page, 2500);
          const t = await page.locator('body').innerText();
          rec.detail = { url: page.url(), navigated: page.url() !== before, dialog: await page.locator('[role=dialog]').filter({ visible: true }).count(), text: (await page.locator('[role=dialog]').filter({ visible: true }).first().innerText().catch(() => '')) || t.split('Akun Saya').pop()!.slice(0, 1500), gagal: /Gagal memuat|Terjadi kesalahan|Oops/i.test(t) };
          await page.keyboard.press('Escape').catch(() => undefined);
        }
      }
      page.off('pageerror', pe);
      rec.apiFailures = v.failures.slice(f0);
      rec.pageErrors = errs;
    } catch (e) { rec.error = String(e).slice(0, 300); }
    out.push(rec);
    fs.writeFileSync(path.join(DIR, 'master-check.json'), JSON.stringify(out, null, 1));
  }
  for (const s of Object.values(sessions)) await s!.close();
  declareStatus(info, 'PASSED', `${out.length} baris dicek`);
});
