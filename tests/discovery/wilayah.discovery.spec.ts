import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { openV2Session, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getRoleCredentials } from '../../src/config/env';

/**
 * DISC-WILAYAH (GET only): where master wilayah (provinsi/kota/kecamatan/kelurahan) lives in legacy Laut/Darat
 * and in V2, and which requests load the data (guard decisions recorded; nothing clicked except navigation by GET).
 */
const OUT = path.resolve(__dirname, '../../data/extracts');
const RX = /wilayah|provinsi|propinsi|kota|kabupaten|kecamatan|kelurahan|desa|region|area|lokasi|master|pelabuhan/i;

for (const sys of ['laut', 'darat'] as LegacySystem[]) {
  test(`DISC-WILAYAH-${sys}`, async ({ browser }, info) => {
    tagTest(info, `DISC-WILAYAH-${sys}`, { module: `Legacy ${sys} / Master wilayah`, layers: ['UI'], roles: ['platform_admin'] });
    test.setTimeout(900_000);
    const creds = getRoleCredentials('platform_admin');
    if (!creds) block(info, 'no admin credentials');
    const { context, guard, baseUrl } = await newLegacyContext(browser, sys);
    const out: Record<string, unknown> = {};
    try {
      const page = await context.newPage();
      const li = await legacyLogin(page, sys, baseUrl, creds!);
      if (!li.ok) block(info, `legacy ${sys} login failed (${li.landing})`);
      out.landing = li.landing;
      const links = await page.evaluate(() => [...document.querySelectorAll('a[href]')].map((a) => ({ label: (a.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60), href: a.getAttribute('href') ?? '' })));
      out.allMenuLinks = [...new Map(links.filter((l) => l.href && !l.href.startsWith('javascript') && l.href !== '#').map((l) => [l.href, l])).values()];
      const cand = (out.allMenuLinks as Array<{ label: string; href: string }>).filter((l) => RX.test(l.label) || RX.test(l.href)).filter((l) => !/logout|keluar|hapus|delete|tambah|add|edit/i.test(l.href));
      out.candidates = cand;
      const pages: unknown[] = [];
      for (const c of cand.slice(0, 15)) {
        const from = guard.events.length;
        await page.goto(new URL(c.href, baseUrl).href, { waitUntil: 'domcontentloaded', timeout: 45_000 }).catch(() => undefined);
        await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
        await page.waitForTimeout(2000);
        pages.push({
          ...c,
          path: new URL(page.url()).pathname,
          title: await page.title(),
          info: (await page.locator('.dataTables_info').first().innerText().catch(() => '')).replace(/\s+/g, ' '),
          tables: await page.evaluate(() => [...document.querySelectorAll('table')].map((t) => ({ th: [...t.querySelectorAll('th')].map((th) => (th.textContent ?? '').trim()).slice(0, 15), rows: t.querySelectorAll('tbody tr').length, first: [...t.querySelectorAll('tbody tr')].slice(0, 2).map((tr) => (tr.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 150)) }))),
          selects: await page.evaluate(() => [...document.querySelectorAll('select')].map((s) => ({ id: s.id, name: s.getAttribute('name'), options: s.options.length, sample: [...s.options].slice(0, 4).map((o) => o.text.trim()) }))),
          requests: [...new Set(guard.events.slice(from).filter((e) => !/\.(js|css|png|jpg|svg|woff2?|ttf|ico|gif)(\?|$)/.test(e.url)).map((e) => `${e.method} ${new URL(e.url).pathname} ${e.action}`))].slice(0, 30),
        });
      }
      out.pages = pages;
      fs.writeFileSync(path.join(OUT, `discovery-wilayah-${sys}.json`), JSON.stringify(out, null, 2));
      declareStatus(info, 'PASSED', 'recorded');
    } finally {
      await context.close();
    }
  });
}

test('DISC-WILAYAH-v2', async ({ browser }, info) => {
  tagTest(info, 'DISC-WILAYAH-v2', { module: 'V2 / Master wilayah', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.setTimeout(300_000);
  const opened = await openV2Session(browser, 'platform_admin');
  if ('error' in opened) block(info, opened.error);
  const s = opened as V2Session;
  if (!s.loginOk) { await s.close(); block(info, `login failed (${s.landingPath})`); }
  const out: Record<string, unknown> = {};
  const seen: Array<{ page: string; method: string; url: string; status: number; sample: string }> = [];
  let cur = '';
  s.page.on('response', async (r) => {
    const u = new URL(r.url());
    if (!u.pathname.startsWith('/api/') || r.request().method() !== 'GET') return;
    const body = await r.text().catch(() => '');
    seen.push({ page: cur, method: 'GET', url: u.pathname + u.search, status: r.status(), sample: body.slice(0, 600) });
  });
  try {
    for (const p of ['/master/provinsi', '/master/kota', '/master/kecamatan', '/master/kelurahan']) {
      cur = p;
      await s.page.goto(p, { waitUntil: 'domcontentloaded' });
      await s.page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
      await s.page.waitForTimeout(2500);
      (out[p] = { headers: await s.page.evaluate(() => [...document.querySelectorAll('th')].map((t) => (t.textContent ?? '').trim())), bodyTail: (await s.page.evaluate(() => document.body.innerText)).split('\n').slice(-12) });
    }
    out.requests = seen;
    fs.writeFileSync(path.join(OUT, 'discovery-wilayah-v2.json'), JSON.stringify(out, null, 2));
    declareStatus(info, 'PASSED', 'recorded');
  } finally {
    await s.close();
  }
});
