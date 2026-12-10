import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { openV2Session, settle } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getRoleCredentials } from '../../src/config/env';
import type { BrowserReadOnlyGuard } from '../../src/safety/browser-guard';

/**
 * STEP1-VARIASI (user approval 2026-11-26, step 1 of the variant-based migration check): GET only.
 * Opens a few legacy + V2 order and lelang detail pages and records WHERE documents/attachments live:
 * dokumen lelang (aanwijzing, lampiran form), lampiran order (foto muat/bongkar, surat jalan, POD),
 * biaya tambahan, penawaran, print/PDF buttons, and third-party origins (e.g. /uploads/).
 * Nothing is clicked except role=tab elements (client-side tab switch). Output (git-ignored):
 * data/extracts/step1-variasi.json
 */
type Row = Record<string, any>;
const DIR = path.resolve(__dirname, '..', '..', 'data', 'extracts');
const rd = (n: string): Row[] => JSON.parse(fs.readFileSync(path.join(DIR, n), 'utf8'));
const KW = /dokumen|lampiran|foto|surat jalan|pod|bukti|aanwijzing|biaya|penawaran|invoice|cetak|print|pdf|unduh|download|lihat file|upload|file/i;

async function capture(page: Page, guard: BrowserReadOnlyGuard, from: number) {
  const dom = await page.evaluate((kwSrc) => {
    const kw = new RegExp(kwSrc, 'i');
    const vis = (e: Element) => (e as HTMLElement).innerText ?? e.textContent ?? '';
    const lines = document.body.innerText.split('\n').map((x) => x.trim()).filter(Boolean);
    const kwLines: string[] = [];
    lines.forEach((l, i) => { if (kw.test(l) && l.length < 120) kwLines.push(`${l}  ⟶  ${(lines[i + 1] ?? '').slice(0, 80)}`); });
    return {
      title: document.title,
      headings: [...document.querySelectorAll('h1,h2,h3,h4,h5,.card-title,.card-header,legend,[role=tab]')].map((h) => vis(h).trim().replace(/\s+/g, ' ').slice(0, 70)).filter(Boolean).slice(0, 60),
      kwLines: [...new Set(kwLines)].slice(0, 80),
      fileLinks: [...document.querySelectorAll('a[href]')].map((a) => ({ text: vis(a).trim().slice(0, 50), href: (a as HTMLAnchorElement).href }))
        .filter((a) => /\.(pdf|jpe?g|png|docx?|xlsx?|zip)(\?|$)|upload|dokumen|assets\/(?!img|js|css|plugins|jeniskendaraan|vendor)|file|cetak|print|download/i.test(a.href) || kw.test(a.text)).slice(0, 60),
      images: [...document.querySelectorAll('img[src]')].map((i) => (i as HTMLImageElement).src).filter((s) => !/logo|icon|avatar|jeniskendaraan|\/img\/|svg|data:/i.test(s)).slice(0, 30),
      buttons: [...document.querySelectorAll('button, a.btn, [role=button], input[type=button]')].map((b) => ({ text: vis(b).trim().replace(/\s+/g, ' ').slice(0, 50), onclick: (b.getAttribute('onclick') ?? '').slice(0, 120), href: b.getAttribute('href') ?? '' }))
        .filter((b) => kw.test(b.text) || kw.test(b.onclick)).slice(0, 40),
      iframes: [...document.querySelectorAll('iframe[src], embed[src], object[data]')].map((f) => f.getAttribute('src') ?? f.getAttribute('data') ?? ''),
    };
  }, KW.source);
  const ev = guard.events.slice(from);
  return {
    finalPath: new URL(page.url()).pathname,
    ...dom,
    requests: [...new Set(ev.filter((e) => e.category !== 'frontend-page-or-asset').map((e) => `${e.method} ${new URL(e.url).origin}${new URL(e.url).pathname.replace(/[0-9a-f-]{36}|[A-Za-z0-9_=-]{20,}/g, '<id>')} ${e.category}/${e.action}`))].slice(0, 60),
    thirdParty: [...new Set(ev.filter((e) => e.category === 'third-party-origin').map((e) => `${new URL(e.url).origin}${new URL(e.url).pathname.split('/').slice(0, 3).join('/')}`))],
  };
}

const out: Record<string, unknown> = { generatedAt: new Date().toISOString() };

// --- sample picks (from list extracts) -------------------------------------------
function pickOrders() {
  const v2 = rd('v2-orders.json');
  const v2by = (src: string) => new Map(v2.filter((o) => o.legacySource === src).map((o) => [String(o.legacyId), o]));
  const D = rd('legacy-darat-order.json'); const vd = v2by('DARAT');
  const L = rd('legacy-laut-order.json'); const vl = v2by('LAUT');
  const first = <T,>(a: T[], f: (x: T) => boolean) => a.find(f);
  const d = [
    ['MULTIPOINT', first(D, (r) => r.rute_asal === 'Multipickup' && r.rute_tujuan === 'Multidrop')],
    ['MULTIDROP selesai', first(D, (r) => r.rute_tujuan === 'Multidrop' && r.status_order === 'ORDER SELESAI')],
    ['MULTIPICKUP selesai', first(D, (r) => r.rute_asal === 'Multipickup' && r.status_order === 'ORDER SELESAI')],
    ['NORMAL selesai + biaya tambahan', first(D, (r) => r.rute_asal !== 'Multipickup' && r.rute_tujuan !== 'Multidrop' && r.status_order === 'ORDER SELESAI' && r.biaya !== '0')],
    ['NORMAL pengiriman', first(D, (r) => r.rute_asal !== 'Multipickup' && r.rute_tujuan !== 'Multidrop' && r.status_order === 'PROSES PENGIRIMAN')],
  ].map(([label, r]: any) => ({ sys: 'darat' as LegacySystem, label, legacyNo: r?.nomor_order, enc: r?.ID, v2: r && vd.get(String(r.decryptedID)) }));
  const l = [
    ['NORMAL done + aanwijzing', first(L, (r) => r.status_order === 'DONE' && r.fileAan && r.tipe_jadwal === 'direct' && vl.get(String(r.ID))?.tipePengiriman === 'NORMAL')],
    ['MULTIDROP done', first(L, (r) => r.status_order === 'DONE' && vl.get(String(r.ID))?.tipePengiriman === 'MULTIDROP')],
    ['CONNECTING done', first(L, (r) => r.status_order === 'DONE' && r.tipe_jadwal === 'connecting')],
    ['biaya tambahan', first(L, (r) => r.biaya !== '0' && r.status_order === 'DONE')],
    ['tanpa aanwijzing', first(L, (r) => !r.fileAan)],
  ].map(([label, r]: any) => ({ sys: 'laut' as LegacySystem, label, legacyNo: r?.ID_Order, enc: r?.ID2, v2: r && vl.get(String(r.ID)) }));
  return [...d, ...l];
}
const ORDER_DETAIL: Record<LegacySystem, string> = { laut: '/order/orderdetail/', darat: '/orderlist/orderdetail/' };
const LELANG_LIST: Record<LegacySystem, string> = { laut: '/lelang/listlelang', darat: '/adminprahu/daftarlelang' };

for (const sys of ['darat', 'laut'] as LegacySystem[]) {
  test(`STEP1-LEGACY-${sys}`, async ({ browser }, info) => {
    tagTest(info, `STEP1-LEGACY-${sys}`, { module: `Legacy ${sys} / detail order + lelang`, layers: ['UI'], roles: ['platform_admin'] });
    test.setTimeout(20 * 60_000);
    const creds = getRoleCredentials('platform_admin');
    if (!creds) block(info, 'no admin credentials');
    const { context, guard, baseUrl } = await newLegacyContext(browser, sys);
    const res: Record<string, unknown>[] = [];
    try {
      const page = await context.newPage();
      const li = await legacyLogin(page, sys, baseUrl, creds!);
      if (!li.ok) block(info, `legacy ${sys} login failed (${li.landing})`);
      for (const o of pickOrders().filter((x) => x.sys === sys)) {
        if (!o.enc) { res.push({ kind: 'order', label: o.label, error: 'no sample' }); continue; }
        const from = guard.events.length;
        await page.goto(new URL(ORDER_DETAIL[sys] + o.enc, baseUrl).href, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
        await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
        await page.evaluate(() => document.querySelectorAll('.collapse, .tab-pane, [style*="display: none"]').forEach((e) => { e.classList.add('show', 'active'); (e as HTMLElement).style.display = 'block'; }));
        res.push({ kind: 'order', label: o.label, legacyNo: o.legacyNo, ...(await capture(page, guard, from)) });
      }
      // lelang: harvest row links from the list, open the first 3 detail-like links
      const from0 = guard.events.length;
      await page.goto(new URL(LELANG_LIST[sys], baseUrl).href, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined);
      await page.waitForTimeout(2500);
      const rows = await page.evaluate(() => [...document.querySelectorAll('table tbody tr')].slice(0, 6).map((tr) => ({
        text: (tr.textContent ?? '').replace(/\s+/g, ' ').slice(0, 140),
        links: [...tr.querySelectorAll('a[href], [onclick]')].map((a) => ({ label: (a.textContent ?? '').trim().slice(0, 30), href: (a as HTMLAnchorElement).href ?? '', onclick: (a.getAttribute('onclick') ?? '').slice(0, 160) })),
      })));
      res.push({ kind: 'lelang-list', rows, ...(await capture(page, guard, from0)) });
      const hrefs = [...new Set(rows.flatMap((r) => r.links).filter((l) => /detail|lihat|view/i.test(l.label + l.href) && l.href.startsWith('http') && !/hapus|delete|batal|edit|ubah/i.test(l.label + l.href)).map((l) => l.href))].slice(0, 3);
      for (const h of hrefs) {
        const from = guard.events.length;
        await page.goto(h, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
        await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
        await page.evaluate(() => document.querySelectorAll('.collapse, .tab-pane, [style*="display: none"]').forEach((e) => { e.classList.add('show', 'active'); (e as HTMLElement).style.display = 'block'; }));
        res.push({ kind: 'lelang-detail', href: h, ...(await capture(page, guard, from)) });
      }
    } finally {
      await context.close();
    }
    out[`legacy-${sys}`] = res;
    fs.writeFileSync(path.join(DIR, `step1-variasi-legacy-${sys}.json`), JSON.stringify(res, null, 2));
    declareStatus(info, 'PASSED', `recorded ${res.length} pages`);
  });
}

test('STEP1-V2', async ({ browser }, info) => {
  tagTest(info, 'STEP1-V2', { module: 'V2 / detail order + lelang', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(20 * 60_000);
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const v2s = s as Exclude<typeof s, { error: string }>;
  if (!v2s.loginOk) block(info, `V2 login failed (${v2s.landingPath})`);
  const res: Record<string, unknown>[] = [];
  const visit = async (kind: string, label: string, url: string, extra: Record<string, unknown> = {}) => {
    const from = v2s.guard.events.length;
    await v2s.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
    await settle(v2s.page, 2500);
    const main = await capture(v2s.page, v2s.guard, from);
    const tabs: Record<string, unknown>[] = [];
    const t = v2s.page.locator('[role=tab]');
    const n = Math.min(await t.count(), 8);
    for (let i = 0; i < n; i++) {
      const name = (await t.nth(i).innerText().catch(() => '')).trim();
      if (/hapus|batal|delete|kirim|simpan|setuju|tolak/i.test(name)) continue;
      const f = v2s.guard.events.length;
      await t.nth(i).click({ timeout: 5000 }).catch(() => undefined);
      await settle(v2s.page, 1500);
      const c = await capture(v2s.page, v2s.guard, f);
      tabs.push({ tab: name, kwLines: c.kwLines, fileLinks: c.fileLinks, images: c.images, buttons: c.buttons, requests: c.requests, thirdParty: c.thirdParty });
    }
    res.push({ kind, label, url, ...extra, ...main, tabs });
  };
  try {
    for (const o of pickOrders()) {
      if (!o.v2) { res.push({ kind: 'order', label: `${o.sys} ${o.label}`, error: 'no V2 match' }); continue; }
      await visit('order', `${o.sys} ${o.label}`, `/order/${o.v2.id}`, { legacyNo: o.legacyNo, orderCode: o.v2.orderCode, tipe: o.v2.tipePengiriman });
    }
    const L = rd('v2-lelang.json');
    const lp = [
      ['DARAT MULTIPICKUP selesai', L.find((l) => l.legacySource === 'DARAT' && l.tipePengiriman === 'MULTIPICKUP' && l.status === 'SELESAI')],
      ['DARAT MULTIDROP selesai', L.find((l) => l.legacySource === 'DARAT' && l.tipePengiriman === 'MULTIDROP' && l.status === 'SELESAI')],
      ['DARAT negosiasi', L.find((l) => l.legacySource === 'DARAT' && l.prosesNego)],
      ['LAUT MULTIDROP selesai', L.find((l) => l.legacySource === 'LAUT' && l.tipePengiriman === 'MULTIDROP' && l.status === 'SELESAI')],
      ['LAUT lelang ulang', L.find((l) => l.legacySource === 'LAUT' && l.pernahLelangUlang)],
    ] as Array<[string, Row | undefined]>;
    for (const [label, l] of lp) {
      if (!l) { res.push({ kind: 'lelang', label, error: 'no sample' }); continue; }
      await visit('lelang', label, `/lelang/${l.id}`, { noLelang: l.noLelang, legacyNo: l.legacyNo });
    }
  } finally {
    await v2s.close();
  }
  out.v2 = res;
  fs.writeFileSync(path.join(DIR, 'step1-variasi-v2.json'), JSON.stringify(res, null, 2));
  declareStatus(info, 'PASSED', `recorded ${res.length} pages`);
});

