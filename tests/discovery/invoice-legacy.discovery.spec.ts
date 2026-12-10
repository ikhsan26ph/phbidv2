import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getRoleCredentials } from '../../src/config/env';

/**
 * DISC-INVOICE-LEGACY (GET only): QC-032 follow-up. Which invoices legacy holds today for the orders whose invoice
 * differs between the guide version (326) and staging (327): Laut 604 / 608 ("PUAN JUMAWAH (EDIT1)") and Darat 2657
 * ("234" vs "M2321"). Opens the order detail page and the per-order invoice page by GET, keeps lines mentioning
 * invoice, and follows same-origin links whose href/label mentions invoice. No clicks on action buttons; the guard
 * blocks every non-GET except login and the approved list queries.
 */
const OUT = path.resolve(__dirname, '../../data/extracts/discovery-invoice-legacy.json');
const DIR = path.resolve(__dirname, '../../data/extracts');
const TARGETS: Array<{ sys: LegacySystem; id: number }> = [
  { sys: 'laut', id: 604 },
  { sys: 'laut', id: 608 },
  { sys: 'darat', id: 2657 },
];
const RE = /invoice|tagihan|faktur/i;

test('DISC-INVOICE-LEGACY', async ({ browser }, info) => {
  tagTest(info, 'DISC-INVOICE-LEGACY', { module: 'Legacy / Invoice per order', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(600_000);
  const creds = getRoleCredentials('platform_admin');
  if (!creds) block(info, 'no admin credentials');
  const out: Array<Record<string, unknown>> = [];
  for (const sys of ['laut', 'darat'] as LegacySystem[]) {
    const rows = JSON.parse(fs.readFileSync(path.join(DIR, `legacy-${sys}-order.json`), 'utf8')) as Array<Record<string, unknown>>;
    const { context, guard, baseUrl } = await newLegacyContext(browser, sys);
    try {
      const page = await context.newPage();
      const li = await legacyLogin(page, sys, baseUrl, creds!);
      if (!li.ok) { out.push({ sys, error: `login failed (${li.landing})` }); continue; }
      for (const t of TARGETS.filter((x) => x.sys === sys)) {
        const r = rows.find((o) => Number(sys === 'laut' ? o.ID : o.decryptedID) === t.id);
        const rec: Record<string, unknown> = { sys, id: t.id, nomor: r ? (r.ID_Order ?? r.nomor_order) : null };
        if (!r) { rec.error = 'not in legacy extract'; out.push(rec); continue; }
        const enc = String(sys === 'laut' ? r.ID2 : r.ID);
        const pages = [
          sys === 'laut' ? `order/orderdetail/${enc}` : `orderlist/orderdetail/${enc}`,
          sys === 'laut' ? `order/uploadinvoice/${t.id}` : `home/uploadinvoice/${t.id}`,
        ];
        const visited: Array<Record<string, unknown>> = [];
        const queue = [...pages.map((p) => new URL(p, baseUrl).href)];
        while (queue.length && visited.length < 8) {
          const url = queue.shift()!;
          if (visited.some((v) => v.url === url)) continue;
          const from = guard.events.length;
          const posts: Array<Record<string, unknown>> = [];
          const onResp = async (rs: import('@playwright/test').Response): Promise<void> => {
            if (rs.request().method() !== 'POST' || !/tampilkan/i.test(new URL(rs.url()).pathname)) return;
            posts.push({ path: new URL(rs.url()).pathname, status: rs.status(), body: (await rs.text().catch(() => '')).slice(0, 20_000) });
          };
          page.on('response', onResp);
          const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch((e) => String(e));
          await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined);
          await page.waitForTimeout(4000);
          page.off('response', onResp);
          await page.evaluate(() => document.querySelectorAll('.collapse, .tab-pane').forEach((e) => e.classList.add('show', 'active')));
          const text = await page.evaluate(() => document.body.innerText).catch(() => '');
          const lines = text.split('\n').map((x) => x.trim()).filter(Boolean);
          const idx = lines.map((l, i) => (RE.test(l) ? i : -1)).filter((i) => i >= 0);
          const ctx = [...new Set(idx.flatMap((i) => [i - 1, i, i + 1, i + 2, i + 3]).filter((i) => i >= 0 && i < lines.length))].sort((a, b) => a - b).map((i) => lines[i]);
          const tables = await page.evaluate(() => [...document.querySelectorAll('table')].map((tb) => [...tb.querySelectorAll('tr')].map((tr) => [...tr.querySelectorAll('th,td')].map((c) => (c.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 120)))).filter((t) => t.length));
          const links = await page.evaluate((re) => [...document.querySelectorAll('a[href], [onclick], [data-href], [data-url]')].map((e) => ({
            label: (e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60),
            href: e.getAttribute('href') ?? e.getAttribute('data-href') ?? e.getAttribute('data-url') ?? '',
            onclick: (e.getAttribute('onclick') ?? '').slice(0, 200),
          })).filter((l) => new RegExp(re, 'i').test(`${l.label} ${l.href} ${l.onclick}`)), RE.source);
          visited.push({
            url, finalUrl: page.url(), status: typeof resp === 'string' ? resp : resp?.status(), title: await page.title().catch(() => ''),
            invoiceLines: ctx.slice(0, 120), posts, tables: tables.filter((t) => RE.test(JSON.stringify(t)) || /nomor|no\./i.test(JSON.stringify(t[0] ?? []))).slice(0, 6), links,
            requests: [...new Set(guard.events.slice(from).map((e) => `${e.method} ${new URL(e.url).pathname} ${e.action}`))].slice(0, 40),
          });
          for (const l of links) {
            const href = l.href && !l.href.startsWith('javascript') && l.href !== '#' ? l.href : (l.onclick.match(/['"]([^'"]*\/[^'"]+)['"]/) ?? [])[1];
            if (!href || /buatinvoice|hapus|delete|batal|cancel|logout|keluar|approve|setuju|tolak|reject|simpan|save|kirim|send|lunas|bayar/i.test(href)) continue;
            const u = new URL(href, page.url());
            if (u.origin === new URL(baseUrl).origin && RE.test(u.href)) queue.push(u.href);
          }
        }
        rec.visited = visited;
        out.push(rec);
      }
    } finally {
      await context.close();
    }
  }
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
  declareStatus(info, 'PASSED', `wrote ${path.basename(OUT)} (${out.length} orders)`);
});

/** DISC-INVOICE-LEGACY-MENU (GET only): where each legacy system links to invoices (menu, order list action menu). */
test('DISC-INVOICE-LEGACY-MENU', async ({ browser }, info) => {
  tagTest(info, 'DISC-INVOICE-LEGACY-MENU', { module: 'Legacy / Invoice menu', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(300_000);
  const creds = getRoleCredentials('platform_admin');
  if (!creds) block(info, 'no admin credentials');
  const out: Record<string, unknown> = {};
  for (const sys of ['laut', 'darat'] as LegacySystem[]) {
    const { context, guard, baseUrl } = await newLegacyContext(browser, sys);
    try {
      const page = await context.newPage();
      const li = await legacyLogin(page, sys, baseUrl, creds!);
      if (!li.ok) { out[sys] = { error: li.landing }; continue; }
      const res: Record<string, unknown> = {};
      for (const p of ['', sys === 'laut' ? 'order/orderlist' : 'orderlist']) {
        const from = guard.events.length;
        await page.goto(new URL(p, baseUrl).href, { waitUntil: 'domcontentloaded', timeout: 60_000 });
        await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined);
        await page.waitForTimeout(3000);
        res[p || '/'] = {
          links: await page.evaluate(() => [...new Set([...document.querySelectorAll('a[href], [onclick]')].map((e) => `${(e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 50)} | ${(e.getAttribute('href') ?? e.getAttribute('onclick') ?? '').replace(/[A-Za-z0-9=]{20,}/g, '<id>').slice(0, 120)}`))]
            .filter((s) => /invoice|tagihan|keuangan|faktur|finance|bayar/i.test(s))),
          requests: [...new Set(guard.events.slice(from).map((e) => `${e.method} ${new URL(e.url).pathname} ${e.action}`))].filter((s) => !/cdn-cgi|beacon|firebase/.test(s)).slice(0, 30),
        };
      }
      out[sys] = res;
    } finally {
      await context.close();
    }
  }
  fs.writeFileSync(path.resolve(__dirname, '../../data/extracts/discovery-invoice-legacy-menu.json'), JSON.stringify(out, null, 2));
  declareStatus(info, 'PASSED', 'wrote discovery-invoice-legacy-menu.json');
});
