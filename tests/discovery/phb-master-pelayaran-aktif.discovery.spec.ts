import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Locator } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getConfig } from '../../src/config/env';

/**
 * PHB-MASTER-PELAYARAN-AKTIF (WRITES on STAGING; user instruction 2026-12-01: "ubah statusnya jadi aktif semua untuk pelayaran").
 * Through the UI only: Master Pelayaran > Edit > Status = Aktif > Simpan, for all pelayaran (non-QATEST; the pelayaran API has no legacySource field) that are
 * currently Tidak Aktif. Name and logo are not changed. Before-state is saved for rollback. Stops at the first failed save.
 * Output: data/extracts/phb-master/pelayaran-aktif.json + screenshots pelayaran-aktif-*.png
 */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
const OUT = path.join(DIR, 'pelayaran-aktif.json');
let S: V2Session;
const out: Record<string, unknown> = { at: new Date().toISOString(), log: [] as unknown[] };
const save = () => fs.writeFileSync(OUT, JSON.stringify(out, null, 1));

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
      .map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 200 && /berhasil|gagal|harus|wajib|error|maksimal|format|tidak valid/i.test(t)))) all.add(t);
    await S.page.waitForTimeout(300);
  }
  return [...all];
}

async function activate(name: string) {
  const page = S.page;
  await page.goto('/master/pelayaran', { waitUntil: 'domcontentloaded' }); await settle(page, 1500);
  const rows = page.locator('table tbody tr').filter({ has: page.locator('td', { hasText: new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`) }) });
  if ((await rows.count()) !== 1) throw new Error(`expected exactly 1 row for "${name}", got ${await rows.count()} (stop)`);
  const row = rows.first();
  const btn = row.locator('button').filter({ hasText: /Edit/i }).first();
  await ((await btn.count()) ? btn : row.locator('button[aria-label*=Edit i], button[title*=Edit i]').first()).click();
  await page.waitForTimeout(1200);
  const dlg = await dialog();
  const nameVal = await dlg.getByPlaceholder(/Masukkan Nama Pelayaran/i).first().inputValue().catch(() => '');
  if (nameVal !== name) throw new Error(`edit dialog name "${nameVal}" != "${name}" (stop)`);
  const sel = dlg.locator('select').filter({ has: page.locator('option', { hasText: 'Tidak Aktif' }) }).first();
  if (await sel.count()) await sel.selectOption({ label: 'Aktif' });
  else {
    await dlg.locator('button').filter({ hasText: /^\s*(Aktif|Tidak Aktif|Pilih Status)\s*$/ }).first().click(); await page.waitForTimeout(600);
    await page.locator('[role=option]:visible, li:visible, button:visible, div:visible').filter({ hasText: /^\s*Aktif\s*$/ }).last().click();
    await page.waitForTimeout(500);
  }
  await dlg.locator('button').filter({ hasText: /^\s*Simpan\s*$/ }).last().click();
  const msgs = await messages(5000);
  const stillOpen = await page.locator('[data-qa-dlg]:visible').count().catch(() => 0);
  return { msgs, dialogStillOpen: stillOpen > 0 };
}

test('PHB-MASTER-PELAYARAN-AKTIF', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-PELAYARAN-AKTIF', { module: 'Aktifkan pelayaran migrasi (instruksi user 1 Des)', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.setTimeout(30 * 60_000);
  fs.mkdirSync(DIR, { recursive: true });
  const s = await openV2Session(browser, 'platform_admin', { writes: true });
  if ('error' in s) block(info, s.error);
  S = s as V2Session;
  if (!S.loginOk) block(info, 'login failed');
  await settle(S.page, 1500);

  const before = await list();
  out.before = before.map((x) => ({ id: x.id, name: x.name, status: x.status, logoUrl: x.logoUrl, legacySource: x.legacySource, legacyId: x.legacyId, updatedAt: x.updatedAt }));
  const targets = before.filter((x) => x.status === false && !/QATEST/i.test(String(x.name)));
  out.targets = targets.map((x) => x.name); save();

  for (const t of targets) {
    const w0 = S.writes.length;
    const rec: Record<string, unknown> = { name: t.name };
    try { rec.result = await activate(t.name); } catch (e) { rec.error = String(e).slice(0, 300); }
    rec.writes = S.writes.slice(w0).map((w) => ({ m: w.method, p: w.path, st: w.status, body: (w.body ?? '').slice(0, 400), resp: (w.response ?? '').slice(0, 300) }));
    await S.page.screenshot({ path: path.join(DIR, `pelayaran-aktif-${t.name.replace(/[^\w]+/g, '-').slice(0, 40)}.png`), fullPage: true }).catch(() => undefined);
    const now = (await list()).find((x) => x.id === t.id);
    rec.after = now ? { name: now.name, status: now.status, logoUrl: now.logoUrl } : 'not found';
    (out.log as unknown[]).push(rec); save();
    const ok = now && now.status === true && now.name === t.name;
    if (!ok) { out.stopped = `stopped after "${t.name}"`; save(); break; }
  }

  const after = await list();
  out.after = after.map((x) => ({ id: x.id, name: x.name, status: x.status, logoUrl: x.logoUrl, updatedAt: x.updatedAt }));
  out.allWrites = S.writes.map((w) => `${w.method} ${w.path} ${w.status}`);
  save();
  await S.close();
  declareStatus(info, 'PASSED', 'discovery (writes on staging: pelayaran status → Aktif)');
});
