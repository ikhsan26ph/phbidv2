import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getRoleCredentials } from '../../src/config/env';
import { openV2Session, settle } from '../../src/fixtures/v2-session';

/**
 * STEP1B-TRACKING (step 1, user approval 2026-11-26): GET only. Where does legacy keep
 * foto muat/bongkar, surat jalan, POD? Opens the penugasan-tracking list, records the row action links,
 * then opens the read-only looking links (lihat/detail/tracking/dokumen) of the first rows.
 * Laut: also the order "Upload Dokumen" and "Biaya Tambahan" pages of one DONE order (pages are viewed, nothing submitted).
 * Output (git-ignored): data/extracts/step1b-tracking-<sys>.json
 */
const DIR = path.resolve(__dirname, '..', '..', 'data', 'extracts');
const SAFE = /lihat|detail|tracking|dokumen|foto|riwayat|history|info/i;
const RISKY = /hapus|delete|batal|cancel|edit|ubah|alihkan|ganti|tambah|input|proses|konfirmasi|selesai|kirim|setuju|tolak|logout|keluar|upload(?!dokumen)|share|chat/i;

async function grab(page: Page) {
  return page.evaluate(() => {
    const lines = document.body.innerText.split('\n').map((x) => x.trim()).filter(Boolean);
    const kw = /dokumen|lampiran|foto|surat jalan|pod|bukti|tanda terima|muat|bongkar|biaya|file|gambar/i;
    return {
      title: document.title,
      path: location.pathname,
      kwLines: [...new Set(lines.filter((l) => kw.test(l) && l.length < 140))].slice(0, 60),
      tables: [...document.querySelectorAll('table')].map((t) => [...t.querySelectorAll('th')].map((th) => (th.textContent ?? '').trim()).filter(Boolean).slice(0, 15)).filter((x) => x.length),
      files: [...document.querySelectorAll('a[href], img[src], iframe[src]')].map((a) => (a as HTMLAnchorElement).href || (a as HTMLImageElement).src || '')
        .filter((h) => /\/assets\/(?!img|js|css|plugins|jeniskendaraan|sosmed|pelayaran)|\.(pdf|jpe?g|png)(\?|$)|uploads/i.test(h) && !/_resources|sosmed|logo|icon/i.test(h)).slice(0, 40),
    };
  });
}

for (const sys of ['darat', 'laut'] as LegacySystem[]) {
  test(`STEP1B-TRACKING-${sys}`, async ({ browser }, info) => {
    tagTest(info, `STEP1B-TRACKING-${sys}`, { module: `Legacy ${sys} / penugasan tracking`, layers: ['UI'], roles: ['platform_admin'] });
    test.setTimeout(20 * 60_000);
    const creds = getRoleCredentials('platform_admin');
    if (!creds) block(info, 'no admin credentials');
    const { context, baseUrl } = await newLegacyContext(browser, sys);
    const res: Record<string, unknown>[] = [];
    try {
      const page = await context.newPage();
      const li = await legacyLogin(page, sys, baseUrl, creds!);
      if (!li.ok) block(info, `legacy ${sys} login failed (${li.landing})`);
      await page.goto(new URL('/home/penugasantracking', baseUrl).href, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined);
      await page.waitForTimeout(3000);
      const rows = await page.evaluate(() => [...document.querySelectorAll('table tbody tr')].slice(0, 8).map((tr) => ({
        text: (tr.textContent ?? '').replace(/\s+/g, ' ').slice(0, 160),
        links: [...tr.querySelectorAll('a[href], [onclick], button')].map((a) => ({ label: (a.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40), href: (a as HTMLAnchorElement).href ?? '', onclick: (a.getAttribute('onclick') ?? '').slice(0, 160) })),
      })));
      res.push({ kind: 'penugasan-list', rows, ...(await grab(page)) });
      const links = rows.flatMap((r) => r.links).filter((l) => l.href.startsWith('http') && SAFE.test(l.label + ' ' + l.href) && !RISKY.test(l.label + ' ' + l.href));
      const byLabel = new Map<string, string>();
      if (process.env.STEP1B_ALL_TRACKING === '1') links.filter((l) => /lihat data tracking/i.test(l.label)).forEach((l, i) => byLabel.set(`${l.label} #${i}`, l.href));
      else for (const l of links) if (!byLabel.has(l.label)) byLabel.set(l.label, l.href);
      for (const [label, href] of [...byLabel.entries()].slice(0, 8)) {
        await page.goto(href, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
        await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
        await page.evaluate(() => document.querySelectorAll('.collapse, .tab-pane, [style*="display: none"]').forEach((e) => { e.classList.add('show', 'active'); (e as HTMLElement).style.display = 'block'; }));
        res.push({ kind: 'penugasan-link', label, href, ...(await grab(page)) });
      }
      if (sys === 'laut') {
        const L = JSON.parse(fs.readFileSync(path.join(DIR, 'legacy-laut-order.json'), 'utf8')) as Array<Record<string, any>>;
        const done = L.find((r) => r.status_order === 'DONE' && r.biaya !== '0');
        if (done) {
          for (const [label, p] of [['Upload Dokumen (view)', `/order/uploaddokumen/${done.ID}`], ['Biaya Tambahan (view)', `/order/biaya_tambahan/${done.ID2}`], ['Lihat Data Unit', `/order/lihatdataunit/${done.ID2}`]]) {
            await page.goto(new URL(p, baseUrl).href, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
            await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
            res.push({ kind: 'order-page', label, legacyNo: done.ID_Order, ...(await grab(page)) });
          }
        }
      }
    } finally {
      await context.close();
    }
    fs.writeFileSync(path.join(DIR, `step1b-tracking-${sys}.json`), JSON.stringify(res, null, 2));
    declareStatus(info, 'PASSED', `recorded ${res.length} pages`);
  });
}

/** STEP1B-V2: API JSON fields (file/document-like keys) of order + lelang detail, and penugasan-tracking pages. GET only. */
test('STEP1B-V2', async ({ browser }, info) => {
  tagTest(info, 'STEP1B-V2', { module: 'V2 / dokumen di API + tracking', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.setTimeout(20 * 60_000);
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const v = s as Exclude<typeof s, { error: string }>;
  if (!v.loginOk) block(info, `V2 login failed (${v.landingPath})`);
  const bodies: Array<{ path: string; json: unknown }> = [];
  v.page.on('response', async (r) => {
    try {
      const u = new URL(r.url());
      if (r.request().method() === 'GET' && u.pathname.startsWith('/api/') && !/auth|notifications|system|setting|organization|shipper-options/.test(u.pathname)) bodies.push({ path: u.pathname + u.search, json: await r.json() });
    } catch { /* not json */ }
  });
  const fileKeys = (o: unknown, pre = '', out: Array<[string, unknown]> = [], depth = 0): Array<[string, unknown]> => {
    if (depth > 6 || o === null || typeof o !== 'object') return out;
    for (const [k, val] of Object.entries(o as Record<string, unknown>)) {
      const p = pre ? `${pre}.${k}` : k;
      if (/dok|doc|file|lampir|foto|photo|image|gambar|url|path|attach|surat|pod|bukti|aanwij|biaya|packing/i.test(k)) out.push([p, typeof val === 'object' ? JSON.stringify(val)?.slice(0, 200) : val]);
      if (typeof val === 'object') fileKeys(Array.isArray(val) ? val[0] : val, p, out, depth + 1);
    }
    return out;
  };
  const res: Record<string, unknown>[] = [];
  const O = JSON.parse(fs.readFileSync(path.join(DIR, 'v2-orders.json'), 'utf8')) as Array<Record<string, any>>;
  const L = JSON.parse(fs.readFileSync(path.join(DIR, 'v2-lelang.json'), 'utf8')) as Array<Record<string, any>>;
  const targets: Array<[string, string]> = [
    ['order laut aanwijzing ORDL00001466', `/order/${O.find((o) => o.orderCode === 'ORDL00001466')?.id}`],
    ['order laut biaya ORDL00001467', `/order/${O.find((o) => o.orderCode === 'ORDL00001467')?.id}`],
    ['order darat multidrop ORDD00002657', `/order/${O.find((o) => o.orderCode === 'ORDD00002657')?.id}`],
    ['lelang laut 1118 (aanwijzing)', `/lelang/${L.find((l) => l.legacySource === 'LAUT' && String(l.legacyId) === '1118')?.id}`],
    ['lelang darat 1843 (dok lelang)', `/lelang/${L.find((l) => l.legacySource === 'DARAT' && String(l.legacyId) === '1843')?.id}`],
  ];
  for (const [label, url] of targets) {
    const from = bodies.length;
    await v.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
    await settle(v.page, 2500);
    const text = await v.page.evaluate(() => document.body.innerText);
    const idx = text.search(/Dokumen/);
    res.push({ label, url, finalPath: new URL(v.page.url()).pathname, textAroundDokumen: idx >= 0 ? text.slice(Math.max(0, idx - 200), idx + 600) : null,
      api: bodies.slice(from).map((b) => ({ path: b.path, fileKeys: fileKeys(b.json).slice(0, 60) })) });
  }
  // penugasan tracking: list, then first detail-like link
  const from = bodies.length;
  await v.page.goto('/penugasan-tracking', { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await settle(v.page, 3000);
  const links = await v.page.evaluate(() => [...document.querySelectorAll('main a[href]')].map((a) => ({ t: (a.textContent ?? '').trim().slice(0, 40), h: (a as HTMLAnchorElement).href })).slice(0, 40));
  const btns = await v.page.evaluate(() => [...document.querySelectorAll('main button')].map((b) => (b.textContent ?? '').trim().slice(0, 40)).filter(Boolean).slice(0, 40));
  res.push({ label: 'penugasan list', links, btns, api: bodies.slice(from).map((b) => ({ path: b.path, fileKeys: fileKeys(b.json).slice(0, 40) })) });
  const det = links.find((l) => /penugasan-tracking\/.+|tracking\/.+/.test(new URL(l.h).pathname));
  if (det) {
    const f2 = bodies.length;
    await v.page.goto(det.h, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
    await settle(v.page, 3000);
    const text = await v.page.evaluate(() => document.body.innerText);
    res.push({ label: 'penugasan detail', url: det.h, text: text.slice(0, 3000), images: await v.page.evaluate(() => [...document.querySelectorAll('img[src]')].map((i) => (i as HTMLImageElement).src).slice(0, 20)),
      thirdParty: [...new Set(v.guard.events.filter((e) => e.category === 'third-party-origin').map((e) => new URL(e.url).origin))],
      api: bodies.slice(f2).map((b) => ({ path: b.path, fileKeys: fileKeys(b.json).slice(0, 60) })) });
  }
  await v.close();
  fs.writeFileSync(path.join(DIR, 'step1b-v2.json'), JSON.stringify(res, null, 2));
  declareStatus(info, 'PASSED', `recorded ${res.length}`);
});
