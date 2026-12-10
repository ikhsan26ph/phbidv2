import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { newLegacyContext } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getRoleCredentials } from '../../src/config/env';

/**
 * DISC-RH13-JADWAL (GET only, legacy Laut): what vessel(s) the legacy schedule holds for connecting orders.
 * User 2026-11-25: vessel count follows the jadwal input (a connecting schedule may keep 1 vessel or change
 * vessel), so it cannot be derived from jumlah_transit. Opens the order detail of each sample by GET, keeps the
 * "Kapal Connecting" .. "HARGA PENGIRIMAN" block (digits NOT masked: ship names/voyages/dates are needed),
 * lists links on the page that look schedule/route related and opens those by GET (guard blocks anything else).
 */
const IDS = (process.env.RH13_IDS ?? '1489,1412,1392').split(',').map((x) => Number(x.trim()));
const LINK_RE = /jadwal|rute|route|kapal|vessel|schedule|transit|tracking/i;

test('DISC-RH13-JADWAL', async ({ browser }, info) => {
  tagTest(info, 'DISC-RH13-JADWAL', { module: 'Legacy laut / Jadwal kapal connecting', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(600_000);
  const creds = getRoleCredentials('platform_admin');
  if (!creds) block(info, 'no admin credentials');
  const orders = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../data/extracts/legacy-laut-order.json'), 'utf8')) as Array<Record<string, unknown>>;
  const { context, guard, baseUrl } = await newLegacyContext(browser, 'laut');
  const out: Array<Record<string, unknown>> = [];
  try {
    const page = await context.newPage();
    const li = await legacyLogin(page, 'laut', baseUrl, creds!);
    if (!li.ok) block(info, `legacy laut login failed (${li.landing})`);
    for (const id of IDS) {
      const r = orders.find((o) => Number(o.ID) === id);
      if (!r) { out.push({ id, error: 'not in legacy extract' }); continue; }
      const rec: Record<string, unknown> = { id, ID_Order: r.ID_Order, JadwalID: r.JadwalID, jumlah_transit: r.jumlah_transit, Nama_Kapal: r.Nama_Kapal, Pelabuhan_Asal: r.Pelabuhan_Asal, Pelabuhan_Tujuan: r.Pelabuhan_Tujuan, ETD: r.ETD, ETA: r.ETA };
      const from = guard.events.length;
      await page.goto(new URL(`order/orderdetail/${String(r.ID2)}`, baseUrl).href, { waitUntil: 'domcontentloaded' });
      await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined);
      await page.waitForTimeout(2500);
      await page.evaluate(() => document.querySelectorAll('.collapse, .tab-pane, [style*="display: none"]').forEach((e) => { e.classList.add('show', 'active'); (e as HTMLElement).style.display = 'block'; }));
      await page.waitForTimeout(500);
      const lines = (await page.evaluate(() => document.body.innerText)).split('\n').map((x) => x.trim()).filter(Boolean);
      const a = lines.findIndex((l) => /Kapal (Connecting|Direct)/i.test(l));
      const b = lines.findIndex((l, i) => i > a && /HARGA PENGIRIMAN/i.test(l));
      rec.vesselBlock = a >= 0 ? lines.slice(a, b > a ? b : a + 60) : null;
      rec.trackingBlock = lines.filter((l) => /kapal|voyage|transit|ETD|ETA|tiba|berangkat/i.test(l)).slice(0, 60);
      const links = await page.evaluate((re) => [...document.querySelectorAll('a[href], [onclick], [data-href], [data-url]')].map((e) => ({
        label: (e.textContent ?? '').trim().slice(0, 40),
        href: e.getAttribute('href') ?? e.getAttribute('data-href') ?? e.getAttribute('data-url') ?? '',
        onclick: (e.getAttribute('onclick') ?? '').slice(0, 160),
      })).filter((l) => new RegExp(re, 'i').test(`${l.label} ${l.href} ${l.onclick}`)), LINK_RE.source);
      rec.links = links;
      rec.detailRequests = [...new Set(guard.events.slice(from).map((e) => `${e.method} ${new URL(e.url).pathname} ${e.action}`))].slice(0, 60);
      // follow same-origin GET links that look like schedule/route pages
      const follow: Array<Record<string, unknown>> = [];
      for (const l of links) {
        const href = l.href && !l.href.startsWith('javascript') && l.href !== '#' ? l.href : (l.onclick.match(/['"]([^'"]*\/[^'"]+)['"]/) ?? [])[1];
        if (!href || !/jadwal|rute|route|schedule|transit/i.test(href)) continue;
        const url = new URL(href, page.url());
        if (url.origin !== new URL(baseUrl).origin || follow.some((f) => f.url === url.href)) continue;
        const p2 = await context.newPage();
        try {
          await p2.goto(url.href, { waitUntil: 'domcontentloaded' });
          await p2.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined);
          await p2.waitForTimeout(2000);
          const t = (await p2.evaluate(() => document.body.innerText)).split('\n').map((x) => x.trim()).filter(Boolean);
          follow.push({ url: url.href, path: new URL(p2.url()).pathname, lines: t.slice(0, 250) });
        } catch (e) {
          follow.push({ url: url.href, error: String(e).slice(0, 200) });
        } finally {
          await p2.close();
        }
      }
      rec.followed = follow;
      out.push(rec);
    }
    fs.writeFileSync(path.resolve(__dirname, '../../data/extracts/discovery-rh13-jadwal.json'), JSON.stringify(out, null, 2));
    declareStatus(info, 'PASSED', `recorded ${out.length} order(s)`);
  } finally {
    await context.close();
  }
});
