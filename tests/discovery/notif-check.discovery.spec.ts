import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { declareStatus, tagTest, block } from '../../src/fixtures/status';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { apiGet } from '../../src/scenarios/rehearsal-impl';
import type { RoleKey } from '../../src/config/env';

/**
 * NOTIF-CHECK (2026-12-04, user report: Case 1 admin/shipper bell empty, Case 2 transporter notification opens
 * "Halaman Tidak Tersedia"; Jams recorded 2026-11-18 on the old LAN server). Re-check on staging:
 *  A (read-only): bell dropdown content per role, notification list + unread count via the app's own GETs,
 *     every distinct refUrl pattern opened by GET (address bar) -> "Halaman Tidak Tersedia"?
 *  B (NOTIF_CLICK=1, staging write session; marks clicked notifications as read): click the first N items in the
 *     bell dropdown like a user and record where the browser lands.
 * Output: data/extracts/notif-check.json + screenshots in test-results.
 */
const OUT = path.resolve(__dirname, '..', '..', 'data', 'extracts', 'notif-check.json');
const ROLES: RoleKey[] = ['platform_admin', 'shipper_a', 'transporter'];
const isVendor = (r: RoleKey) => r === 'transporter';
const listApi = (r: RoleKey) => (isVendor(r) ? '/api/vendor/notifications' : '/api/notifications');
const bellOf = (page: Page) => page.locator('header button.dropdown-toggle:visible').first();
const norm = (u: string) => u.split('?')[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, '<id>').replace(/\/[A-Za-z0-9_-]*\d[A-Za-z0-9_-]{4,}/g, '/<x>');

async function pageState(page: Page) {
  return page.evaluate(() => ({ path: location.pathname + location.search, unavailable: /Halaman Tidak Tersedia/i.test(document.body.innerText), h: (document.querySelector('h1,h2,h3,h4')?.textContent ?? '').trim().slice(0, 80) }));
}

async function bellSnapshot(page: Page) {
  return page.evaluate(() => {
    const menu = document.querySelector('header .dropdown-menu.show, header [class*=dropdown-menu][class*=show], header [role=menu]');
    const txt = (menu?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const items = menu ? [...menu.querySelectorAll('a, li, [role=menuitem], [class*=item]')].map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()).filter((t) => t.length > 5).slice(0, 15) : [];
    return { menuFound: Boolean(menu), text: txt.slice(0, 600), items: [...new Set(items)] };
  });
}

const results: Record<string, unknown> = { at: new Date().toISOString() };
test.afterAll(() => fs.writeFileSync(OUT, JSON.stringify(results, null, 2)));

for (const role of ROLES) {
  test(`NOTIF-A-${role}`, async ({ browser }, info) => {
    tagTest(info, `NOTIF-A-${role}`, { module: 'Notifikasi', layers: ['UI', 'API'], roles: [role] });
    test.setTimeout(15 * 60_000);
    const s = await openV2Session(browser, role);
    if ('error' in s) block(info, s.error);
    if (!s.loginOk) block(info, `login ${role} failed`);
    try {
      const page = s.page;
      const notifResp: string[] = [];
      page.on('response', (r) => { if (/notif/i.test(r.url())) notifResp.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
      await settle(page, 2500);
      await bellOf(page).click().catch(() => undefined);
      await page.waitForTimeout(3500);
      await page.screenshot({ path: info.outputPath(`bell-${role}.png`) });
      const bell = await bellSnapshot(page);
      // all notifications (page through)
      const items: any[] = [];
      let total: number | null = null;
      for (let p = 1; p <= 20; p++) {
        const r = await apiGet(s, `${listApi(role)}?page=${p}&limit=100`);
        if (p === 1) results[`${role}-listStatus`] = r.status;
        const d = r.json?.data;
        total = d?.meta?.total ?? total;
        const batch = d?.items ?? (Array.isArray(d) ? d : []);
        items.push(...batch);
        if (batch.length < 100) break;
      }
      const unread = await apiGet(s, `${listApi(role)}/unread-count`);
      const pats = new Map<string, { n: number; sample: string; cats: Set<string> }>();
      for (const x of items) {
        const k = norm(String(x.refUrl ?? '(none)'));
        const e = pats.get(k) ?? { n: 0, sample: String(x.refUrl ?? ''), cats: new Set<string>() };
        e.n++; e.cats.add(`${x.category}|${x.notifKey ?? ''}`); pats.set(k, e);
      }
      const links: unknown[] = [];
      for (const [k, e] of pats) {
        if (!e.sample || !e.sample.startsWith('/')) { links.push({ pattern: k, n: e.n, skipped: 'no relative refUrl', sample: e.sample }); continue; }
        await page.goto(e.sample, { waitUntil: 'domcontentloaded' }).catch(() => undefined);
        await settle(page, 2500);
        const st = await pageState(page);
        if (st.unavailable) await page.screenshot({ path: info.outputPath(`unavailable-${role}-${links.length}.png`) });
        links.push({ pattern: k, n: e.n, kinds: [...e.cats].slice(0, 6), sample: e.sample, final: st.path, unavailable: st.unavailable, heading: st.h });
      }
      // notification page
      const notifPage = isVendor(role) ? '/vendor-portal/notifikasi' : '/notifikasi';
      await page.goto(notifPage, { waitUntil: 'domcontentloaded' }).catch(() => undefined);
      await settle(page, 3000);
      await page.screenshot({ path: info.outputPath(`page-${role}.png`), fullPage: false });
      const np = await pageState(page);
      const newest = items.slice(0, 5).map((x) => ({ createdAt: x.createdAt, category: x.category, notifKey: x.notifKey, title: x.title, refUrl: x.refUrl, isRead: x.isRead ?? x.readAt ?? null }));
      results[role] = { landing: s.landingPath, org: s.organization(), bell, notifResponses: [...new Set(notifResp)], total, fetched: items.length, unread: unread.json?.data ?? unread.status, newest, notifPage: np, links };
      const dead = (links as any[]).filter((l) => l.unavailable);
      declareStatus(info, dead.length || !items.length ? 'FAILED' : 'PASSED', `${role}: total ${total}, fetched ${items.length}, patterns ${pats.size}, unavailable ${dead.length}`);
    } finally {
      await (s as V2Session).close();
    }
  });
}

for (const role of ROLES) {
  test(`NOTIF-B-${role}`, async ({ browser }, info) => {
    tagTest(info, `NOTIF-B-${role}`, { module: 'Notifikasi', layers: ['UI'], roles: [role] });
    test.skip(process.env.NOTIF_CLICK !== '1', 'NOTIF_CLICK not set');
    test.setTimeout(15 * 60_000);
    const N = Number(process.env.NOTIF_CLICK_N ?? 3);
    const out: unknown[] = [];
    for (let i = 0; i < N; i++) {
      const s = await openV2Session(browser, role, { writes: true });
      if ('error' in s) block(info, s.error);
      try {
        const page = s.page;
        await settle(page, 2500);
        const from = new URL(page.url()).pathname;
        await bellOf(page).click();
        await page.waitForTimeout(3000);
        // pick the i-th notification of a distinct refUrl pattern (from the app's own list GET), click its message text in the bell
        const r = await apiGet(s, `${listApi(role)}?page=1&limit=100`);
        const all: any[] = r.json?.data?.items ?? [];
        const seen = new Set<string>();
        const picks = all.filter((x) => !x.isRead).filter((x) => { const k = norm(String(x.refUrl)); if (seen.has(k)) return false; seen.add(k); return true; });
        if (i >= picks.length) { out.push({ i, note: `only ${picks.length} patterns` }); break; }
        const it = picks[i];
        const msg = String(it.message ?? '').slice(0, 40);
        const target = page.getByText(msg, { exact: false }).first();
        await target.scrollIntoViewIfNeeded({ timeout: 10_000 }).catch(() => undefined);
        const label = `${it.title} : ${String(it.message).slice(0, 100)}`;
        const href = it.refUrl;
        const ok = await target.click({ timeout: 15_000 }).then(() => true, () => false);
        if (!ok) { out.push({ i, label, href, note: 'message text not clickable/visible in bell' }); results[`click-${role}`] = out; continue; }
        await page.waitForTimeout(1500);
        await settle(page, 3000);
        const st = await pageState(page);
        await page.screenshot({ path: info.outputPath(`click-${role}-${i}.png`) });
        out.push({ i, from, label, href, landed: st.path, unavailable: st.unavailable, heading: st.h, writes: s.writes.map((w) => `${w.method} ${w.path} ${w.status}`) });
        results[`click-${role}`] = out;
      } finally {
        await (s as V2Session).close();
      }
    }
    results[`click-${role}`] = out;
    const dead = (out as any[]).filter((o) => o.unavailable);
    declareStatus(info, dead.length ? 'FAILED' : 'PASSED', `${role}: clicked ${out.length}, unavailable ${dead.length}`);
  });
}

test('NOTIF-PREF', async ({ browser }, info) => {
  tagTest(info, 'NOTIF-PREF', { module: 'Notifikasi', layers: ['API'], roles: ROLES });
  test.setTimeout(10 * 60_000);
  const out: Record<string, unknown> = {};
  for (const role of ROLES) {
    const s = await openV2Session(browser, role);
    if ('error' in s) block(info, s.error);
    try {
      const pre = isVendor(role) ? '/api/vendor' : '/api';
      out[`${role}-pref`] = (await apiGet(s, `${pre}/setting/notification-preference`)).json;
      if (role === 'platform_admin') out.general = (await apiGet(s, '/api/setting/general')).json;
    } finally {
      await (s as V2Session).close();
    }
  }
  fs.writeFileSync(OUT.replace('.json', '-pref.json'), JSON.stringify(out, null, 2));
  declareStatus(info, 'PASSED', 'prefs saved');
});
