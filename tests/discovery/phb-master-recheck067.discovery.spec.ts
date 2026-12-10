import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Response } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getConfig } from '../../src/config/env';

/**
 * PHB-MASTER-RECHECK067 (READ-ONLY; user 2026-12-07 "YA / BOLEH").
 * QC-067 recheck: Master Kota paging at limit=100 must return every city exactly once.
 * A) API: GET /city?page=1..N&limit=100 (same as the screen, no sort/filter), repeated RUNS times, vs GET /city?limit=1000.
 * B) UI: /master/kota, 100 per page, click page 1..last, capture /city responses (data[].id) from Network.
 * C) Filter one missing city in the UI (if any) to prove it exists.
 * D) createdAt ties: number of distinct createdAt, tie groups crossing a page boundary (order of limit=1000 list).
 * Output: data/extracts/phb-master/recheck067.json + recheck067-*.png
 */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
const OUT = path.join(DIR, 'recheck067.json');
const RUNS = Number(process.env.QC067_RUNS ?? 3);
let S: V2Session;
const out: Record<string, unknown> = { at: new Date().toISOString() };
const save = () => fs.writeFileSync(OUT, JSON.stringify(out, null, 1));

type City = { id: string; name: string; createdAt?: string };

async function getJson(q: string): Promise<any> {
  const api = getConfig().apiBaseUrl.replace(/\/$/, '');
  return S.page.evaluate(async ({ u, auth }) => {
    const r = await fetch(u, { method: 'GET', headers: auth ? { Authorization: auth } : {} });
    return { status: r.status, body: await r.json().catch(() => null) };
  }, { u: `${api}/city${q}`, auth: S.authHeader() });
}

function analyse(pages: Array<{ page: number; ids: City[] }>, total: number, all: City[]) {
  const flat = pages.flatMap((p) => p.ids.map((c) => ({ ...c, page: p.page })));
  const cnt = new Map<string, number[]>();
  for (const c of flat) cnt.set(c.id, [...(cnt.get(c.id) ?? []), c.page]);
  const byId = new Map(all.map((c) => [c.id, c]));
  const dups = [...cnt].filter(([, p]) => p.length > 1).map(([id, p]) => ({ id, name: byId.get(id)?.name ?? flat.find((x) => x.id === id)?.name, pages: p }));
  const missing = all.filter((c) => !cnt.has(c.id)).map((c) => ({ id: c.id, name: c.name, createdAt: c.createdAt }));
  return { totalData: total, rows: flat.length, unique: cnt.size, dups, missing, ok: cnt.size === total && flat.length === total && missing.length === 0 };
}

test('PHB-MASTER-RECHECK067', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-RECHECK067', { module: 'Recheck QC-067 paging Master Kota', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.setTimeout(15 * 60_000);
  fs.mkdirSync(DIR, { recursive: true });
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  S = s as V2Session;
  if (!S.loginOk) block(info, 'login failed');
  await settle(S.page, 1500);

  // full list
  const allRes = await getJson('?limit=1000');
  const all: City[] = (allRes.body?.data ?? []).map((c: any) => ({ id: String(c.id), name: c.name, createdAt: c.createdAt }));
  out.full = { status: allRes.status, totalData: allRes.body?.meta?.totalData, n: all.length, meta: allRes.body?.meta };

  // D) createdAt ties
  const groups = new Map<string, City[]>();
  for (const c of all) groups.set(String(c.createdAt), [...(groups.get(String(c.createdAt)) ?? []), c]);
  const boundary: unknown[] = [];
  for (let b = 100; b < all.length; b += 100) {
    const a = all[b - 1]; const z = all[b];
    if (a && z && a.createdAt === z.createdAt) boundary.push({ between: `${b}/${b + 1}`, createdAt: a.createdAt, group: groups.get(String(a.createdAt))?.map((c) => c.name) });
  }
  const tieOrder = { asc: 0, desc: 0, mixed: 0, byName: 0 };
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const ids = g.map((c) => c.id); const sa = [...ids].sort(); const sd = [...sa].reverse();
    if (ids.join() === sa.join()) tieOrder.asc++; else if (ids.join() === sd.join()) tieOrder.desc++; else tieOrder.mixed++;
    const nm = g.map((c) => c.name); if (nm.join() === [...nm].sort().join()) tieOrder.byName++;
  }
  out.tieOrder = tieOrder;
  out.boundaryIds = boundary.map((b: any) => ({ ...b, ids: groups.get(b.createdAt)?.map((c) => `${c.id}:${c.name}`) }));
  out.createdAt = { distinct: groups.size, of: all.length, tieGroups: [...groups.values()].filter((g) => g.length > 1).length, boundaryTies: boundary };
  save();

  // A) API paging, RUNS times
  const runs: unknown[] = [];
  for (let r = 1; r <= RUNS; r++) {
    const pages: Array<{ page: number; ids: City[] }> = []; let total = 0; let last = 1;
    for (let p = 1; p <= last && p <= 20; p++) {
      const res = await getJson(`?page=${p}&limit=100`);
      total = res.body?.meta?.totalData ?? total;
      last = res.body?.meta?.totalPage ?? res.body?.meta?.totalPages ?? Math.ceil(total / 100);
      pages.push({ page: p, ids: (res.body?.data ?? []).map((c: any) => ({ id: String(c.id), name: c.name })) });
      if (r === 1 && p === 1) out.metaSample = res.body?.meta;
    }
    runs.push({ run: r, ...analyse(pages, total, all), sizes: pages.map((p) => p.ids.length) });
    save();
  }
  out.apiRuns = runs;

  // B) UI paging, capture responses
  const page = S.page;
  const caps: Array<{ url: string; page: number; ids: City[]; total: number }> = [];
  const on = async (r: Response) => {
    const u = r.url();
    if (!/\/api\/city\?/.test(u) || r.request().method() !== 'GET') return;
    try {
      const j = await r.json();
      const pg = Number(new URL(u).searchParams.get('page') ?? 1);
      caps.push({ url: u.replace(/^https?:\/\/[^/]+/, ''), page: pg, total: j?.meta?.totalData, ids: (j?.data ?? []).map((c: any) => ({ id: String(c.id), name: c.name })) });
    } catch { /* */ }
  };
  page.on('response', on);
  await page.goto('/master/kota', { waitUntil: 'domcontentloaded' }); await settle(page, 2000);
  await page.locator('select:not(header select)').last().selectOption('100').catch(() => undefined);
  await settle(page, 2500);
  for (let pg = 2; pg <= 10; pg++) {
    const btn = page.locator('button:not(aside *)').filter({ hasText: new RegExp(`^\\s*${pg}\\s*$`) }).first();
    if (!(await btn.count())) break;
    await btn.click().catch(() => undefined); await settle(page, 2000);
  }
  await page.screenshot({ path: path.join(DIR, 'recheck067-ui-lastpage.png'), fullPage: true }).catch(() => undefined);
  page.off('response', on);
  const ui100 = caps.filter((c) => /limit=100\b/.test(c.url));
  const lastByPage = new Map<number, typeof ui100[number]>();
  for (const c of ui100) lastByPage.set(c.page, c);
  const uiPages = [...lastByPage.values()].sort((a, b) => a.page - b.page);
  out.ui = { urls: caps.map((c) => c.url), ...analyse(uiPages, uiPages[0]?.total ?? 0, all), sizes: uiPages.map((p) => p.ids.length) };
  save();

  // C) filter a missing city (if any)
  const miss = [...(runs as any[]).flatMap((r) => r.missing), ...((out.ui as any).missing ?? [])][0];
  if (miss) {
    await page.goto('/master/kota', { waitUntil: 'domcontentloaded' }); await settle(page, 1500);
    const inp = page.locator('input[placeholder*="nama kota" i]').first();
    if (!(await inp.isVisible().catch(() => false))) await page.locator('button:not(aside *)').filter({ hasText: /^\s*Filter\s*$/ }).first().click().catch(() => undefined);
    await inp.fill(miss.name).catch(() => undefined);
    const apply = page.locator('button:not(aside *)').filter({ hasText: /^\s*Terapkan\s*$/ }).first();
    if (await apply.isVisible().catch(() => false)) await apply.click().catch(() => undefined); else await inp.press('Enter').catch(() => undefined);
    await settle(page, 2000);
    out.filterMissing = { name: miss.name, rows: await page.evaluate(() => [...document.querySelectorAll('table tbody tr')].map((r) => (r.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean)) };
    await page.screenshot({ path: path.join(DIR, 'recheck067-filter-missing.png'), fullPage: true }).catch(() => undefined);
  }
  out.writes = S.writes.map((w) => `${w.method} ${w.path}`);
  save();
  await S.close();
  declareStatus(info, 'PASSED', 'discovery');
});
