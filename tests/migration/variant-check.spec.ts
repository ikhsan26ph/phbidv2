import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, notExecuted, tagTest } from '../../src/fixtures/status';
import { getRoleCredentials } from '../../src/config/env';
import { compareFields, parseLegacy, parseV2, type Comparison } from '../../src/reconciliation/detail-compare';
import { loadOrgMapping } from '../../src/reconciliation/detail-compare-report';

/**
 * VARIANT-CHECK-<menu> (variant-based migration check, user plan 2026-11-26, step 3+).
 * Reads data/extracts/step2-sampel.csv, and for each sample of the chosen menu:
 *  - V2 list: the record can be found through the page's own search box (typed text only, Enter = GET search)
 *  - V2 detail: page opens (no 4xx/5xx API responses, no page errors, no "Oops"), no garbled values
 *  - legacy detail: page opens; text captured
 *  - field comparison (order: existing detail-compare rules; other menus: text captured, compared in their step)
 * GET only (+ the approved legacy POSTs in READ_POST_EXCEPTIONS). Runs only with VARIANT_MENU=<menu>; VARIANT_LIMIT=n limits rows.
 * Output (git-ignored): data/extracts/variant-check-<menu>.json
 */
type Row = Record<string, string>;
const DIR = path.resolve(__dirname, '..', '..', 'data', 'extracts');
const MENU = (process.env.VARIANT_MENU ?? '').toLowerCase();
const LIMIT = Number(process.env.VARIANT_LIMIT ?? 0);
const ONLY = (process.env.VARIANT_NO ?? '').split(',').filter(Boolean);

function readCsv(file: string): Row[] {
  const [head, ...lines] = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/);
  const split = (l: string) => { const out: string[] = []; let cur = ''; let q = false; for (let i = 0; i < l.length; i++) { const c = l[i]; if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; };
  const h = split(head);
  return lines.map((l) => Object.fromEntries(split(l).map((v, i) => [h[i], v])));
}
const rd = (n: string) => JSON.parse(fs.readFileSync(path.join(DIR, n), 'utf8')) as Array<Record<string, any>>;

const GARBLED = /�|\bNaN\b|\bundefined\b|Invalid Date|\[object Object\]|Ã.|â€/;
const ERROR_TEXT = /Oops! Halaman Tidak Tersedia|Terjadi kesalahan|Gagal memuat|Something went wrong|Internal Server Error|404 Not Found/i;


/** V2 "Data Barang" table cells (same reader as tests/migration/detail-compare.spec.ts). */
async function v2Barang(page: Page) {
  return page.evaluate(() => {
    const out = { nama: [] as string[], kemasan: [] as string[], berat: [] as string[] };
    for (const t of Array.from(document.querySelectorAll('table'))) {
      const heads = Array.from(t.querySelectorAll('th')).map((x) => (x as HTMLElement).innerText.split('\n').map((y) => y.trim()).filter(Boolean));
      const col = (label: string) => { const i = heads.findIndex((h) => h.includes(label)); return i < 0 ? null : { i, sub: heads[i].indexOf(label), n: heads[i].length }; };
      const want = { nama: col('Nama Barang'), kemasan: col('Kemasan'), berat: col('Berat') };
      if (!want.nama) continue;
      for (const tr of Array.from(t.querySelectorAll('tbody tr'))) {
        const cells = Array.from(tr.querySelectorAll('td')) as HTMLElement[];
        for (const k of ['nama', 'kemasan', 'berat'] as const) {
          const c = want[k];
          if (!c || !cells[c.i]) continue;
          const lines = cells[c.i].innerText.split('\n').map((y) => y.trim()).filter(Boolean);
          out[k].push((lines.length === c.n ? lines[c.sub] : lines.join(' ')) ?? '');
        }
      }
    }
    return out;
  });
}

interface OpenCheck { url: string; finalPath: string; ok: boolean; problems: string[]; text: string }

async function openV2(v: V2Session, url: string, waitFor?: string): Promise<OpenCheck> {
  const from = v.failures.length;
  const pageErrors: string[] = [];
  const onErr = (e: Error) => pageErrors.push(String(e.message).slice(0, 160));
  v.page.on('pageerror', onErr);
  const go = () => v.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await go().catch(() => go()).catch((e) => pageErrors.push(`goto (2x): ${String(e).slice(0, 120)}`));
  if (waitFor) await v.page.getByText(waitFor, { exact: true }).first().waitFor({ timeout: 30_000 }).catch(() => undefined);
  await settle(v.page, 2000);
  v.page.off('pageerror', onErr);
  const text = await v.page.evaluate(() => { const t = document.body.innerText; const i = t.indexOf('Preferensi Notifikasi'); return i > 0 ? t.slice(i) : t; });
  const problems: string[] = [];
  for (const f of v.failures.slice(from)) if (!/notifications|unread-count/.test(f.path)) problems.push(`API ${f.method} ${f.path.replace(/[0-9a-f-]{36}/g, '<id>')} → ${f.status}`);
  for (const e of pageErrors) problems.push(`page error: ${e}`);
  const err = text.match(ERROR_TEXT);
  if (err) problems.push(`teks error di layar: "${err[0]}"`);
  const g = text.match(new RegExp(`.{0,40}(${GARBLED.source}).{0,40}`));
  if (g) problems.push(`nilai rusak di layar: "${g[0].replace(/\s+/g, ' ')}"`);
  return { url, finalPath: new URL(v.page.url()).pathname, ok: problems.length === 0, problems, text };
}

async function openLegacy(page: Page, url: string): Promise<OpenCheck> {
  const problems: string[] = [];
  const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch((e) => { problems.push(`goto: ${String(e).slice(0, 120)}`); return null; });
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
  await page.evaluate(() => document.querySelectorAll('.collapse, .tab-pane, [style*="display: none"]').forEach((e) => { e.classList.add('show', 'active'); (e as HTMLElement).style.display = 'block'; }));
  if (resp && resp.status() >= 400) problems.push(`HTTP ${resp.status()}`);
  const text = await page.evaluate(() => document.body.innerText);
  if (/login|masuk/i.test(new URL(page.url()).pathname)) problems.push('diarahkan ke halaman login');
  return { url, finalPath: new URL(page.url()).pathname, ok: problems.length === 0, problems, text };
}

/** V2 list: open the page's Filter panel, type the code into the matching field, press "Terapkan", check the row shows up.
 *  (Filter/Terapkan only change the list query; no data is changed.) */
async function v2ListFind(v: V2Session, listPath: string, code: string, field: RegExp): Promise<{ found: boolean; apiFound?: boolean; how: string }> {
  await v.page.goto(listPath, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
  await settle(v.page, 2000);
  const inputs = () => v.page.locator('input[type="text"], input[type="search"]').filter({ visible: true });
  const findField = async () => {
    const n = await inputs().count();
    const seen: string[] = [];
    for (let i = 0; i < n; i++) { const ph = (await inputs().nth(i).getAttribute('placeholder')) ?? ''; seen.push(ph); if (field.test(ph)) return { i, seen }; }
    return { i: -1, seen };
  };
  await v.page.getByRole('button', { name: /^Filter\b/ }).first().click({ timeout: 15_000 }).catch(() => undefined);
  await v.page.waitForTimeout(1200);
  let f = await findField();
  if (f.i < 0) {
    await v.page.getByRole('button', { name: /^Filter\b/ }).first().click({ timeout: 15_000 }).catch(() => undefined);
    await v.page.waitForTimeout(1200);
    f = await findField();
  }
  if (f.i < 0) return { found: false, how: `kolom filter ${field} tidak ditemukan (ada: ${f.seen.join(' | ') || '-'})` };
  const box = v.page.getByPlaceholder(f.seen[f.i], { exact: true }).first();
  await box.fill('');
  await box.fill(code);
  await v.page.waitForTimeout(700);
  const respP = v.page.waitForResponse((r) => r.request().method() === 'GET' && r.url().includes(encodeURIComponent(code).slice(0, 8)) && new URL(r.url()).pathname.startsWith('/api/'), { timeout: 30_000 }).catch(() => null);
  const apply = v.page.getByRole('button', { name: 'Terapkan' }).first();
  if (await apply.count()) await apply.click({ timeout: 10_000 }).catch(() => undefined);
  else await box.press('Enter').catch(() => undefined);
  const resp = await respP;
  let apiFound: boolean | undefined;
  if (resp) { try { apiFound = JSON.stringify(await resp.json()).includes(code); } catch { /* not json */ } }
  const found = await v.page.getByText(code, { exact: false }).first().waitFor({ timeout: 20_000 }).then(() => true).catch(() => false);
  if (!found && process.env.VARIANT_DEBUG) await v.page.screenshot({ path: path.join(DIR, `vc-list-${code.replace(/[^\w-]/g, '_')}.png`) });
  const value = await box.inputValue().catch(() => '?');
  return { found, apiFound, how: `filter "${f.seen[f.i]}" = ${code} di ${listPath} (nilai kolom: ${value}, respons API: ${resp ? resp.url().split('?')[1] : 'tidak ada'})` };
}

const MENUS: Record<string, { v2List: string; field: RegExp; key: (r: Row) => string; v2Detail: (r: Row) => string; waitFor?: string; legacyDetail: (r: Row, sys: LegacySystem) => string | null }> = {
  order: {
    v2List: '/order', field: /ID Order/i, key: (r) => r.v2Code, v2Detail: (r) => `/order/${r.v2Id}`, waitFor: 'Data Barang',
    legacyDetail: (r, sys) => {
      if (sys === 'darat') { const x = rd('legacy-darat-order.json').find((o) => String(o.decryptedID) === r.legacyId); return x ? `/orderlist/orderdetail/${x.ID}` : null; }
      const x = rd('legacy-laut-order.json').find((o) => String(o.ID) === r.legacyId); return x ? `/order/orderdetail/${x.ID2}` : null;
    },
  },
  lelang: {
    v2List: '/lelang', field: /Lelang/i, key: (r) => r.v2Code, v2Detail: (r) => `/lelang/${r.v2Id}`, waitFor: 'Peserta Lelang',
    legacyDetail: (r, sys) => (r.legacyId && /^\d+$/.test(r.legacyId) ? (sys === 'darat' ? `/home/detaillelang/${r.legacyId}` : `/lelang/detaillistLelang/${r.legacyId}`) : null),
  },
  penugasan: { v2List: '/penugasan-tracking', field: /Order/i, key: (r) => r.v2Code, v2Detail: (r) => `/penugasan-tracking/${r.v2Id}`, legacyDetail: () => null },
  invoice: { v2List: '/monitoring-invoice', field: /No\. Invoice/i, key: (r) => r.legacyId, v2Detail: () => '/monitoring-invoice', legacyDetail: () => null },
};

test(`VARIANT-CHECK-${MENU || 'none'}`, async ({ browser }, info) => {
  tagTest(info, `VARIANT-CHECK-${MENU}`, { module: `Migrasi / cek variasi ${MENU}`, layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(4 * 60 * 60_000);
  if (!MENUS[MENU]) notExecuted(info, 'set VARIANT_MENU=order|lelang|penugasan|invoice');
  const cfg = MENUS[MENU];
  const creds = getRoleCredentials('platform_admin');
  if (!creds) block(info, 'no admin credentials');
  let rows = readCsv(path.join(DIR, 'step2-sampel.csv')).filter((r) => r.menu.toLowerCase() === MENU);
  if (ONLY.length) rows = rows.filter((r) => ONLY.includes(r.no));
  if (LIMIT) rows = rows.slice(0, LIMIT);

  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const v = s as V2Session;
  if (!v.loginOk) block(info, `V2 login failed (${v.landingPath})`);
  const legacy: Partial<Record<LegacySystem, { page: Page; baseUrl: string; close: () => Promise<void> }>> = {};
  const getLegacy = async (sys: LegacySystem) => {
    if (legacy[sys]) return legacy[sys]!;
    const { context, baseUrl } = await newLegacyContext(browser, sys);
    const page = await context.newPage();
    const li = await legacyLogin(page, sys, baseUrl, creds!);
    if (!li.ok) throw new Error(`legacy ${sys} login failed`);
    return (legacy[sys] = { page, baseUrl, close: () => context.close() });
  };

  const out: Record<string, unknown>[] = [];
  const apiLog: string[] = [];
  v.page.on('response', (resp) => { const u = new URL(resp.url()); if (u.pathname.startsWith('/api/')) apiLog.push(`${resp.request().method()} ${u.pathname.replace(/[0-9a-f-]{36}/g, '<id>')} ${resp.status()}`); });
  try {
    for (const r of rows) {
      const sys = r.sys.toLowerCase() as LegacySystem;
      const rec: Record<string, unknown> = { no: r.no, sys: r.sys, legacyNo: r.legacyNo, v2Code: r.v2Code, variasi: r.variasi_diwakili, catatan: r.catatan };
      try {
        if (!r.v2Id) {
          rec.hasil = 'TIDAK_ADA_DI_V2';
          rec.list = r.legacyNo ? await v2ListFind(v, cfg.v2List, r.legacyNo, /./) : null;
        } else {
          let list = cfg.key(r) ? await v2ListFind(v, cfg.v2List, cfg.key(r), cfg.field) : { found: true, how: 'dilewati: record V2 tanpa nomor (draf)' };
          if (!list.found) { const again = await v2ListFind(v, cfg.v2List, cfg.key(r), cfg.field); list = { ...again, how: `${again.how} [percobaan ke-2; ke-1: ${list.found ? 'ketemu' : 'tidak ketemu'}]` }; }
          rec.list = list;
          let d = await openV2(v, cfg.v2Detail(r), cfg.waitFor);
          const loaded = (t: string) => !cfg.waitFor || t.includes(cfg.waitFor);
          if (!d.ok || !loaded(d.text)) {
            const first = d;
            d = await openV2(v, cfg.v2Detail(r), cfg.waitFor);
            rec.percobaanPertama = { ok: first.ok, problems: first.problems, termuat: loaded(first.text) };
          }
          if (!loaded(d.text)) d.problems.push(`halaman tidak termuat penuh ("${cfg.waitFor}" tidak muncul)`), (d.ok = false);
          rec.v2 = { ok: d.ok, problems: d.problems, finalPath: d.finalPath };
          rec.v2Text = d.text.slice(0, 20000);
          if (MENU === 'order') rec.v2Fields = parseV2(d.text, await v2Barang(v.page));
          if (!d.ok) rec.v2Api = apiLog.slice(-25);
        }
        const lp = cfg.legacyDetail(r, sys);
        if (lp) {
          const L = await getLegacy(sys);
          const ld = await openLegacy(L.page, new URL(lp, L.baseUrl).href);
          rec.legacy = { ok: ld.ok, problems: ld.problems, finalPath: ld.finalPath };
          rec.legacyText = ld.text.slice(0, 20000);
          if (MENU === 'order' && rec.v2Fields) {
            const lf = parseLegacy(ld.text);
            const cmp: Comparison[] = compareFields(lf, rec.v2Fields as never, sys, loadOrgMapping(sys));
            rec.comparisons = cmp;
            rec.beda = cmp.filter((c) => c.result === 'BEDA' || c.result === 'KOSONG_DI_V2').map((c) => `${c.field}: ${c.result} (legacy "${c.legacy.slice(0, 60)}" / V2 "${c.v2.slice(0, 60)}")`);
          }
        }
        if (!rec.hasil) {
          const v2ok = (rec.v2 as { ok: boolean } | undefined)?.ok ?? false;
          const listOk = (rec.list as { found: boolean } | undefined)?.found ?? false;
          const beda = (rec.beda as string[] | undefined)?.length ?? 0;
          rec.hasil = !v2ok ? 'V2_TIDAK_BISA_DIBUKA' : !listOk ? 'TIDAK_KETEMU_DI_LIST' : beda ? 'ADA_BEDA' : 'OK';
        }
      } catch (e) {
        rec.hasil = 'ERROR_SCRIPT';
        rec.error = String(e).slice(0, 300);
      }
      out.push(rec);
      fs.writeFileSync(path.join(DIR, `variant-check-${MENU}${process.env.VARIANT_OUT_SUFFIX ?? ''}.json`), JSON.stringify(out, null, 2));
    }
  } finally {
    await v.close();
    for (const l of Object.values(legacy)) await l?.close();
  }
  const tally = out.reduce<Record<string, number>>((a, r) => ((a[String(r.hasil)] = (a[String(r.hasil)] ?? 0) + 1), a), {});
  declareStatus(info, 'PASSED', `${out.length} sampel ${MENU}: ${JSON.stringify(tally)} (PASSED = cek dijalankan, bukan berarti tidak ada beda)`);
});
