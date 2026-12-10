import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getRoleCredentials } from '../../src/config/env';

/**
 * PENUGASAN-CHECK (variant-based migration check, step 6, user plan 2026-11-26). For each penugasan sample in
 * data/extracts/step2-sampel.csv:
 *  - V2: list filter (ID Order), detail /penugasan-tracking/<id> opens without errors; detail + events API JSON captured
 *  - legacy Darat: penugasan list filter (approved POST searchpenugasantracking) → "Lihat Data Tracking" of the same
 *    armada (ARMADA n = V2 urutan) → each "DETAIL" popup (approved POST getdetailtracking) → text + photo paths
 *  - legacy Laut: /home/lihatdatatracking/<order ID2> → each "DATA DETAIL" popup (approved POST ceklogin + getdetailtracking)
 * Only DETAIL/DATA DETAIL/Filter/Lihat are clicked, never EDIT. Output (git-ignored): data/extracts/penugasan-check.json
 * Optional: PENUGASAN_NO=1,2 ; PENUGASAN_EXTRA=<orderCode>,... (extra V2 order codes, e.g. to find Laut photos)
 */
type Row = Record<string, string>;
const DIR = path.resolve(__dirname, '..', '..', 'data', 'extracts');
const rd = (n: string) => JSON.parse(fs.readFileSync(path.join(DIR, n), 'utf8')) as Array<Record<string, any>>;
function readCsv(file: string): Row[] {
  const [head, ...lines] = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/);
  const split = (l: string) => { const out: string[] = []; let cur = ''; let q = false; for (let i = 0; i < l.length; i++) { const c = l[i]; if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; };
  const h = split(head);
  return lines.map((l) => Object.fromEntries(split(l).map((v, i) => [h[i], v])));
}
const GARBLED = /�|\bNaN\b|\bundefined\b|Invalid Date|\[object Object\]/;

async function legacyOpen(page: Page, url: string) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
}

/** Click every DETAIL-like button and read the popup (text + image paths). */
async function readPopups(page: Page, label: RegExp) {
  const btns = page.getByText(label);
  const n = await btns.count();
  const out: Array<{ i: number; title: string; text: string; fotos: string[] }> = [];
  for (let i = 0; i < n; i++) {
    await btns.nth(i).scrollIntoViewIfNeeded().catch(() => undefined);
    await btns.nth(i).click({ timeout: 5000 }).catch(() => undefined);
    await page.waitForTimeout(2500);
    const m = await page.evaluate(() => {
      const el = [...document.querySelectorAll('.modal.show, .modal[style*="block"], .modal.in')].pop() as HTMLElement | undefined;
      if (!el) return null;
      return { text: el.innerText.slice(0, 2500), fotos: [...el.querySelectorAll('img')].map((x) => x.getAttribute('src') ?? '').filter((s) => !/_resources|tombol_close|icon/i.test(s)) };
    });
    if (m) out.push({ i, title: m.text.split('\n')[0], text: m.text, fotos: [...new Set(m.fotos)] });
    await page.keyboard.press('Escape').catch(() => undefined);
    await page.evaluate(() => document.querySelectorAll('.modal.show, .modal.in').forEach((e) => { e.classList.remove('show', 'in'); (e as HTMLElement).style.display = 'none'; }));
    await page.evaluate(() => document.querySelectorAll('.modal-backdrop').forEach((e) => e.remove()));
    await page.waitForTimeout(300);
  }
  return out;
}

test('PENUGASAN-CHECK', async ({ browser }, info) => {
  tagTest(info, 'PENUGASAN-CHECK', { module: 'Migrasi / Penugasan & Tracking', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.setTimeout(4 * 60 * 60_000);
  const creds = getRoleCredentials('platform_admin');
  if (!creds) block(info, 'no admin credentials');
  const only = (process.env.PENUGASAN_NO ?? '').split(',').filter(Boolean);
  let rows = readCsv(path.join(DIR, 'step2-sampel.csv')).filter((r) => r.menu === 'Penugasan' && (!only.length || only.includes(r.no)));
  const P = rd('v2-penugasan.json');
  const O = new Map(rd('v2-orders.json').map((o) => [o.orderCode, o]));
  for (const code of (process.env.PENUGASAN_EXTRA ?? '').split(',').filter(Boolean)) {
    for (const p of P.filter((x) => x.orderCode === code)) rows.push({ no: `X-${code}`, menu: 'Penugasan', sys: code.startsWith('ORDL') ? 'LAUT' : 'DARAT', legacyNo: O.get(code)?.legacyNo ?? '', legacyId: O.get(code)?.legacyId ?? '', v2Code: code, v2Id: p.id, variasi_diwakili: 'tambahan', catatan: 'tambahan' });
  }
  const LL = new Map(rd('legacy-laut-order.json').map((o) => [String(o.ID), o]));

  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const v = s as V2Session;
  const api: Record<string, unknown> = {};
  v.page.on('response', async (r) => { const u = new URL(r.url()); const m = u.pathname.match(/penugasan-tracking\/([^/]+)\/(detail|events)$/); if (m) { try { api[`${m[1]}/${m[2]}`] = await r.json(); } catch { /* */ } } });
  const legacy: Partial<Record<LegacySystem, { page: Page; baseUrl: string; close: () => Promise<void> }>> = {};
  const getLegacy = async (sys: LegacySystem) => {
    if (legacy[sys]) return legacy[sys]!;
    const { context, baseUrl } = await newLegacyContext(browser, sys);
    const page = await context.newPage();
    if (!(await legacyLogin(page, sys, baseUrl, creds!)).ok) throw new Error(`legacy ${sys} login failed`);
    return (legacy[sys] = { page, baseUrl, close: () => context.close() });
  };

  const out: Record<string, unknown>[] = [];
  try {
    for (const r of rows) {
      const sys = r.sys.toLowerCase() as LegacySystem;
      const rec: Record<string, unknown> = { no: r.no, sys: r.sys, legacyNo: r.legacyNo, v2Code: r.v2Code, v2Id: r.v2Id, variasi: r.variasi_diwakili, catatan: r.catatan };
      try {
        // ---- V2 list
        await v.page.goto('/penugasan-tracking', { waitUntil: 'domcontentloaded', timeout: 60_000 });
        await settle(v.page, 2000);
        await v.page.getByRole('button', { name: /^Filter\b/ }).first().click({ timeout: 15_000 }).catch(() => undefined);
        await v.page.waitForTimeout(1200);
        const ph = await v.page.locator('input[type="text"]').filter({ visible: true }).evaluateAll((els) => els.map((e) => e.getAttribute('placeholder') ?? ''));
        const target = ph.find((p) => /Order/i.test(p));
        let listFound = false;
        if (target) {
          const box = v.page.getByPlaceholder(target, { exact: true }).first();
          await box.fill(''); await box.fill(r.v2Code); await v.page.waitForTimeout(700);
          await v.page.getByRole('button', { name: 'Terapkan' }).first().click({ timeout: 10_000 }).catch(() => undefined);
          listFound = await v.page.getByText(r.v2Code).first().waitFor({ timeout: 20_000 }).then(() => true).catch(() => false);
        }
        rec.listV2 = { found: listFound, field: target ?? '(tidak ada kolom Order)' };
        // ---- V2 detail
        const from = v.failures.length;
        const errs: string[] = [];
        const onErr = (e: Error) => errs.push(e.message.slice(0, 150));
        v.page.on('pageerror', onErr);
        await v.page.goto(`/penugasan-tracking/${r.v2Id}`, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch((e) => errs.push(String(e).slice(0, 120)));
        await settle(v.page, 4000);
        v.page.off('pageerror', onErr);
        const text = await v.page.evaluate(() => document.body.innerText);
        const problems = [...v.failures.slice(from).filter((f) => !/notifications/.test(f.path)).map((f) => `API ${f.method} ${f.path.replace(/[0-9a-f-]{36}/g, '<id>')} → ${f.status}`), ...errs.map((e) => `page error: ${e}`)];
        if (/Oops! Halaman Tidak Tersedia|Gagal memuat|Terjadi kesalahan/.test(text)) problems.push('teks error di layar');
        const g = text.match(new RegExp(`.{0,30}(${GARBLED.source}).{0,30}`)); if (g) problems.push(`nilai rusak: "${g[0]}"`);
        rec.v2 = { ok: problems.length === 0, problems };
        rec.v2Detail = api[`${r.v2Id}/detail`] ?? null;
        rec.v2Events = api[`${r.v2Id}/events`] ?? null;
        // ---- legacy
        const L = await getLegacy(sys);
        if (sys === 'darat') {
          await legacyOpen(L.page, new URL('/home/penugasantracking', L.baseUrl).href);
          await L.page.getByRole('button', { name: 'Filter' }).first().click().catch(() => undefined);
          await L.page.waitForTimeout(1200);
          await L.page.locator('#OrderID').fill(r.legacyNo);
          await L.page.locator('#OrderID').press('Enter');
          await L.page.waitForTimeout(3500);
          const links = await L.page.evaluate(() => [...new Set([...document.querySelectorAll('table tbody tr a[href*="lihatdatatrackingpenugasan"]')].map((a) => (a as HTMLAnchorElement).href))]);
          const urutan = (rec.v2Detail as any)?.data?.assignment?.urutan;
          const cand: Array<{ url: string; armada: number | null; text: string }> = [];
          for (const u of links.slice(0, 12)) {
            await legacyOpen(L.page, u);
            const t = await L.page.evaluate(() => document.body.innerText);
            const m = t.match(/ARMADA (\d+)/);
            cand.push({ url: u, armada: m ? Number(m[1]) : null, text: t });
            if (m && Number(m[1]) === urutan) break;
          }
          const pick = cand.find((c) => c.armada === urutan) ?? (cand.length === 1 && urutan < 100 ? cand[0] : undefined);
          rec.legacyCandidates = cand.map((c) => ({ url: c.url, armada: c.armada }));
          if (pick) {
            if (L.page.url() !== pick.url) await legacyOpen(L.page, pick.url);
            const t = await L.page.evaluate(() => document.body.innerText);
            const i = t.indexOf('LIHAT DATA TRACKING');
            rec.legacyUrl = pick.url;
            rec.legacyText = t.slice(Math.max(0, i), i + 6000);
            rec.legacyPopups = await readPopups(L.page, /^\s*DETAIL\s*$/);
          } else rec.legacyNote = `penugasan legacy armada ${urutan} tidak ditemukan (${links.length} link)`;
        } else {
          // link from the penugasan list (approved POST searchpenugasantracking), fallback: /home/lihatdatatracking/<ID2>
          await legacyOpen(L.page, new URL('/home/penugasantracking', L.baseUrl).href);
          await L.page.getByRole('button', { name: /Filter/ }).first().click().catch(() => undefined);
          await L.page.waitForTimeout(1200);
          const boxes = L.page.locator('#OrderID, input[name="OrderID"], input[placeholder*="Order" i]').filter({ visible: true });
          if (await boxes.count()) { await boxes.first().fill(r.legacyNo); await boxes.first().press('Enter'); await L.page.waitForTimeout(3500); }
          const links = await L.page.evaluate(() => [...new Set([...document.querySelectorAll('table tbody tr a[href*="lihatdatatracking"]')].map((a) => (a as HTMLAnchorElement).href))]);
          const lo = LL.get(r.legacyId);
          const u = links[0] ?? (lo ? new URL(`/home/lihatdatatracking/${lo.ID2}`, L.baseUrl).href : null);
          rec.legacyCandidates = links;
          if (u) {
            await legacyOpen(L.page, u);
            const t = await L.page.evaluate(() => document.body.innerText);
            const i = t.indexOf('LIHAT DATA TRACKING');
            rec.legacyUrl = u;
            if (/Tidak Memiliki Akses/.test(t)) rec.legacyNote = 'legacy: "Anda Tidak Memiliki Akses Ke Halaman Tersebut"';
            rec.legacyText = t.slice(Math.max(0, i), i + 6000);
            if (i >= 0) rec.legacyPopups = await readPopups(L.page, /^\s*DATA DETAIL\s*$/);
          } else rec.legacyNote = 'link tracking legacy Laut tidak ditemukan di list';
        }
      } catch (e) {
        rec.error = String(e).slice(0, 300);
      }
      out.push(rec);
      fs.writeFileSync(path.join(DIR, `penugasan-check${process.env.PENUGASAN_OUT_SUFFIX ?? ''}.json`), JSON.stringify(out, null, 2));
    }
  } finally {
    await v.close();
    for (const l of Object.values(legacy)) await l?.close();
  }
  declareStatus(info, 'PASSED', `${out.length} penugasan dicek (lihat data/extracts/penugasan-check.json)`);
});
