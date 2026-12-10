import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { newLegacyContext } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getConfig, getRoleCredentials } from '../../src/config/env';

/**
 * PHB-MASTER-RECHECK069 (WRITES on STAGING; user 2026-12-07 "ini recheck, simpan dengan perubahan juga tidak apa-apa coba semuanya").
 * QC-069 recheck: logoUrl of all pelayaran (API), Edit dialog state for SUNTRACO INTIM TRANSPORT (label *, logo field, preview),
 * Simpan without logo: (1) no change, (2) Status → Tidak Aktif, (3) revert → Aktif. Name/logo never changed. Legacy Laut list: read-only.
 * Output: data/extracts/phb-master/recheck069.json + recheck069-*.png
 */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
const OUT = path.join(DIR, 'recheck069.json');
const TARGET = process.env.QC069_TARGET ?? 'SUNTRACO INTIM TRANSPORT';
let S: V2Session;
const out: Record<string, unknown> = { at: new Date().toISOString(), target: TARGET };
const save = () => fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
const shot = (p: Page, n: string) => p.screenshot({ path: path.join(DIR, `recheck069-${n}.png`), fullPage: true }).catch(() => undefined);

async function list(): Promise<any[]> {
  const api = getConfig().apiBaseUrl.replace(/\/$/, '');
  return S.page.evaluate(async ({ u, auth }) => {
    const r = await fetch(u, { method: 'GET', headers: auth ? { Authorization: auth } : {} });
    const j = await r.json().catch(() => null);
    return Array.isArray(j?.data) ? j.data : [];
  }, { u: `${api}/pelayarans?page=1&limit=100`, auth: S.authHeader() });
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

async function messages(ms = 5000): Promise<string[]> {
  const all = new Set<string>(); const end = Date.now() + ms;
  while (Date.now() < end) {
    for (const t of await S.page.evaluate(() => [...document.querySelectorAll('[role=alert], [data-sonner-toast], [class*=toast], [class*=error], [class*=text-red], p, span')]
      .map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 200 && /berhasil|gagal|harus|wajib|error|maksimal|format|tidak valid|logo/i.test(t)))) all.add(t);
    await S.page.waitForTimeout(300);
  }
  return [...all];
}

async function openEdit(name: string): Promise<Locator> {
  const page = S.page;
  await page.goto('/master/pelayaran', { waitUntil: 'domcontentloaded' }); await settle(page, 1500);
  const rows = page.locator('table tbody tr').filter({ has: page.locator('td', { hasText: new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`) }) });
  if ((await rows.count()) !== 1) throw new Error(`expected exactly 1 row for "${name}", got ${await rows.count()} (stop)`);
  const row = rows.first();
  const btn = row.locator('button').filter({ hasText: /Edit/i }).first();
  await ((await btn.count()) ? btn : row.locator('button[aria-label*=Edit i], button[title*=Edit i]').first()).click();
  await page.waitForTimeout(2000);
  const dlg = await dialog();
  const nameVal = await dlg.getByPlaceholder(/Masukkan Nama Pelayaran/i).first().inputValue().catch(() => '');
  if (nameVal !== name) throw new Error(`edit dialog name "${nameVal}" != "${name}" (stop)`);
  return dlg;
}

async function dialogState(dlg: Locator) {
  return dlg.evaluate((root) => ({
    text: (root.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 600),
    labels: [...root.querySelectorAll('label')].map((l) => (l.textContent ?? '').replace(/\s+/g, ' ').trim()),
    inputs: [...root.querySelectorAll('input')].map((i) => ({ type: i.type, name: i.name, placeholder: i.placeholder, value: i.type === 'file' ? `${i.files?.length ?? 0} file` : i.value, required: i.required, accept: i.accept })),
    imgs: [...root.querySelectorAll('img')].map((m) => ({ src: m.getAttribute('src'), alt: m.alt, complete: m.complete, naturalWidth: m.naturalWidth, broken: m.complete && m.naturalWidth === 0 })),
  }));
}

async function setStatus(dlg: Locator, label: 'Aktif' | 'Tidak Aktif') {
  const page = S.page;
  const sel = dlg.locator('select').filter({ has: page.locator('option', { hasText: 'Tidak Aktif' }) }).first();
  if (await sel.count()) { await sel.selectOption({ label }); return; }
  await dlg.locator('button, [role=combobox]').filter({ hasText: /^\s*(Aktif|Tidak Aktif|Pilih Status)\s*$/ }).first().click(); await page.waitForTimeout(600);
  await page.locator('[role=option]:visible').filter({ hasText: new RegExp(`^\\s*${label}\\s*$`) }).last().click();
  await page.waitForTimeout(500);
}

async function saveRun(step: string, status?: 'Aktif' | 'Tidak Aktif') {
  const w0 = S.writes.length;
  const rec: Record<string, unknown> = { step };
  try {
    const dlg = await openEdit(TARGET);
    if (status) await setStatus(dlg, status);
    rec.before = await dialogState(dlg);
    await dlg.locator('button').filter({ hasText: /^\s*Simpan\s*$/ }).last().click();
    rec.msgs = await messages(5000);
    rec.dialogStillOpen = (await S.page.locator('[data-qa-dlg]:visible, [role=dialog]:visible').count().catch(() => 0)) > 0;
  } catch (e) { rec.error = String(e).slice(0, 300); }
  await shot(S.page, step);
  rec.writes = S.writes.slice(w0).map((w) => ({ m: w.method, p: w.path, st: w.status, body: (w.body ?? '').slice(0, 600), resp: (w.response ?? '').slice(0, 400) }));
  const now = (await list()).find((x) => x.name === TARGET);
  rec.after = now ? { status: now.status, logoUrl: now.logoUrl, updatedAt: now.updatedAt } : 'not found';
  return rec;
}

test('PHB-MASTER-RECHECK069', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-RECHECK069', { module: 'Recheck QC-069 logo pelayaran', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.setTimeout(20 * 60_000);
  fs.mkdirSync(DIR, { recursive: true });
  const s = await openV2Session(browser, 'platform_admin', { writes: true });
  if ('error' in s) block(info, s.error);
  S = s as V2Session;
  if (!S.loginOk) block(info, 'login failed');
  await settle(S.page, 1500);

  // A. API logoUrl of every pelayaran + can the logo be loaded as an image
  const all = await list();
  const apiOrigin = new URL(getConfig().apiBaseUrl).origin;
  const logos = await S.page.evaluate(async ({ items, origin }) => {
    const load = (u: string) => new Promise<number>((res) => { const i = new Image(); i.onload = () => res(i.naturalWidth); i.onerror = () => res(0); i.src = u; setTimeout(() => res(-1), 10000); });
    const r = [];
    for (const x of items) {
      const u = String(x.logoUrl ?? '');
      const empty = !u || /\/uploads\/?$/.test(u);
      const abs = u.startsWith('http') ? u : origin + (u.startsWith('/') ? '' : '/') + u;
      r.push({ id: x.id, name: x.name, status: x.status, logoUrl: x.logoUrl, empty, imgWidth: empty ? null : await load(abs), createdAt: x.createdAt, updatedAt: x.updatedAt });
    }
    return r;
  }, { items: all, origin: apiOrigin });
  out.list = logos;
  out.summary = { total: logos.length, nonQatest: logos.filter((x) => !/QATEST/i.test(x.name)).length, emptyLogo: logos.filter((x) => x.empty).length,
    emptyNonQatest: logos.filter((x) => x.empty && !/QATEST/i.test(x.name)).length, loadable: logos.filter((x) => (x.imgWidth ?? 0) > 0).length, sample: all[0] };
  save();
  await S.page.goto('/master/pelayaran', { waitUntil: 'domcontentloaded' }); await settle(S.page, 2000);
  out.listUi = await S.page.evaluate(() => ({ headers: [...document.querySelectorAll('th')].map((t) => (t.textContent ?? '').trim()), imgsInTable: document.querySelectorAll('table img').length }));
  await shot(S.page, 'list');

  // B. Edit dialog state (opened, closed with Batal)
  try {
    const dlg = await openEdit(TARGET);
    await S.page.waitForTimeout(1500);
    out.editDialog = await dialogState(dlg);
    await shot(S.page, 'edit-dialog');
    await dlg.locator('button').filter({ hasText: /^\s*Batal\s*$/ }).last().click().catch(() => undefined);
  } catch (e) { out.editDialog = { error: String(e).slice(0, 300) }; }
  save();

  // C. Simpan without logo: no change, → Tidak Aktif, → Aktif (revert)
  const startStatus = all.find((x) => x.name === TARGET)?.status;
  out.saves = [] as unknown[];
  (out.saves as unknown[]).push(await saveRun('save-nochange')); save();
  (out.saves as unknown[]).push(await saveRun('save-tidakaktif', 'Tidak Aktif')); save();
  (out.saves as unknown[]).push(await saveRun('save-revert-aktif', startStatus === false ? 'Tidak Aktif' : 'Aktif')); save();
  const fin = (await list()).find((x) => x.name === TARGET);
  out.final = { startStatus, status: fin?.status, logoUrl: fin?.logoUrl, restored: fin?.status === startStatus };
  out.allWrites = S.writes.map((w) => `${w.method} ${w.path} ${w.status}`);
  save();
  await S.close();

  // D. Legacy Laut Master Pelayaran (read-only)
  const creds = getRoleCredentials('platform_admin');
  try {
    const { context, baseUrl } = await newLegacyContext(browser, 'laut');
    const page = await context.newPage();
    if (!(await legacyLogin(page, 'laut', baseUrl, creds!)).ok) throw new Error('legacy login failed');
    await page.goto(new URL('/adminprahu/pelayaran', baseUrl).toString(), { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined); await page.waitForTimeout(2500);
    const rows: unknown[] = [];
    for (let i = 0; i < 10; i++) {
      rows.push(...await page.evaluate(() => [...document.querySelectorAll('table tbody tr')].map((tr) => ({
        cells: [...tr.querySelectorAll('td')].map((td) => (td.textContent ?? '').trim()),
        img: [...tr.querySelectorAll('img')].map((m) => ({ src: m.getAttribute('src'), w: m.naturalWidth })),
      }))));
      await page.screenshot({ path: path.join(DIR, `recheck069-legacy-laut-p${i + 1}.png`), fullPage: true }).catch(() => undefined);
      const next = page.locator('a, button').filter({ hasText: /Selanjutnya/ }).last();
      if (!(await next.count()) || !(await next.isVisible().catch(() => false)) || /disabled/.test((await next.getAttribute('class')) ?? '')) break;
      const before = JSON.stringify(rows.slice(-1));
      await next.click({ timeout: 5000 }).catch(() => undefined);
      await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined); await page.waitForTimeout(1200);
      const first = await page.evaluate(() => (document.querySelector('table tbody tr')?.textContent ?? '').trim());
      if (before.includes(first.slice(0, 20)) && i > 0) break;
    }
    out.legacy = { info: await page.evaluate(() => (document.body.innerText.match(/(Menampilkan|Showing)[^\n]*/) ?? [''])[0]), rows };
    await context.close();
  } catch (e) { out.legacy = { error: String(e).slice(0, 300) }; }
  save();
  declareStatus(info, 'PASSED', 'discovery (writes on staging: pelayaran status toggle + revert)');
});
