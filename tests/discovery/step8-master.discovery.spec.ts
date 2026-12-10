import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getRoleCredentials } from '../../src/config/env';
import type { RoleKey } from '../../src/config/env';

/**
 * STEP8-MASTER-DISCOVERY (read-only). Maps master / akun menus:
 *  V2 (admin, transporter, shipper_a): sidebar links → page GET API calls (status, totalData, first-row keys).
 *  Legacy Darat/Laut (admin): menu links with master/user/akun/vendor/transporter → GET page; records POSTs the guard blocked
 *  (= list queries that need approval) and the rows already rendered in the HTML.
 * Output: data/extracts/step8-master-discovery.json
 */
const OUT = path.resolve(__dirname, '../../data/extracts/step8-master-discovery.json');
const V2_RE = /master|vendor|transporter|akun|pengguna|user|organisasi|sopir|armada|consignee|barang/i;
const LEG_RE = /master|user|akun|vendor|transporter|sopir|armada|consignee|barang|pelabuhan|pelayaran|kapal|kemasan|unit|kontainer|bidder|shipper|owner|pengguna/i;
const SKIP = /logout|keluar|hapus|delete|tambah|add|edit|create|simpan|approve|setuju|tolak|nonaktif|aktifkan|reset/i;

async function v2Role(browser: import('@playwright/test').Browser, role: RoleKey, out: Record<string, unknown>) {
  const s = await openV2Session(browser, role);
  if ('error' in s) { out[role] = { error: s.error }; return; }
  const v = s as V2Session;
  const page = v.page;
  await settle(page, 2500);
  const links = await page.evaluate(() => [...new Set([...document.querySelectorAll('a[href]')].map((a) => `${(a.textContent ?? '').trim()}|${new URL((a as HTMLAnchorElement).href).pathname}`))]);
  const pick = links.filter((l) => V2_RE.test(l) && !/\/$/.test(l.split('|')[1] || '/'));
  const res: unknown[] = [];
  for (const l of pick) {
    const [label, p] = l.split('|');
    const apis: unknown[] = [];
    const onResp = async (r: import('@playwright/test').Response) => {
      if (!r.url().includes('/api/') || r.request().method() !== 'GET' || /notifications|system\/status|auth\/|setting\/site|me\/organization/.test(r.url())) return;
      let info: Record<string, unknown> = { url: r.url().replace(/^https:\/\/[^/]+/, ''), st: r.status() };
      try { const j = await r.json(); const d = Array.isArray(j?.data) ? j.data : Array.isArray(j?.data?.items) ? j.data.items : null; info = { ...info, total: j?.meta?.totalData ?? j?.meta?.total ?? j?.data?.meta?.total ?? (d ? d.length : undefined), keys: d?.[0] ? Object.keys(d[0]) : undefined, first: d?.[0] ? JSON.stringify(d[0]).slice(0, 600) : undefined }; } catch { /* */ }
      apis.push(info);
    };
    page.on('response', onResp);
    await page.goto(p, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
    await settle(page, 2500);
    page.off('response', onResp);
    const tabs = await page.evaluate(() => [...document.querySelectorAll('[role=tab], button')].map((b) => (b.textContent ?? '').trim()).filter((t) => t && t.length < 30).slice(0, 40));
    res.push({ label, path: p, final: new URL(page.url()).pathname, apis, tabs });
  }
  out[role] = { links: pick, pages: res };
  await v.close();
}

async function legacySys(browser: import('@playwright/test').Browser, sys: LegacySystem, out: Record<string, unknown>) {
  const creds = getRoleCredentials('platform_admin')!;
  const { context, guard, baseUrl } = await newLegacyContext(browser, sys);
  const page: Page = await context.newPage();
  if (!(await legacyLogin(page, sys, baseUrl, creds)).ok) { out[`legacy_${sys}`] = { error: 'login' }; return; }
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
  const links = await page.evaluate(() => [...new Set([...document.querySelectorAll('a[href]')].map((a) => `${(a.textContent ?? '').replace(/\s+/g, ' ').trim()}|${(a as HTMLAnchorElement).href}`))]);
  const origin = new URL(baseUrl).origin;
  const pick = links.filter((l) => { const [t, h] = l.split('|'); return h?.startsWith(origin) && LEG_RE.test(`${t} ${h}`) && !SKIP.test(h) && !/\.pdf|assets\//i.test(h); });
  const res: unknown[] = [];
  for (const l of pick) {
    const [label, href] = l.split('|');
    const from = guard.events.length;
    const resp = await page.goto(href, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch((e) => String(e));
    await page.waitForLoadState('networkidle', { timeout: 12_000 }).catch(() => undefined);
    const ev = guard.events.slice(from).filter((e: any) => e.method !== 'GET' || e.action === 'block');
    const tables = await page.evaluate(() => [...document.querySelectorAll('table')].map((t) => ({ head: [...t.querySelectorAll('thead th')].map((h) => (h.textContent ?? '').trim()).join(' | '), rows: t.querySelectorAll('tbody tr').length, first: (t.querySelector('tbody tr')?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) })));
    const info = (await page.locator('body').innerText().catch(() => '')).match(/Menampilkan[^\n]*data|Showing[^\n]*entries/)?.[0];
    res.push({ label, path: new URL(href).pathname, status: typeof resp === 'string' ? resp.slice(0, 100) : resp?.status(), final: new URL(page.url()).pathname, nonGet: [...new Set(ev.map((e: any) => `${e.method} ${new URL(e.url).pathname} ${e.action}`))], tables, info });
  }
  out[`legacy_${sys}`] = { links: pick, pages: res };
  await context.close();
}

test('STEP8-MASTER-DISCOVERY', async ({ browser }, info) => {
  tagTest(info, 'STEP8-MASTER-DISCOVERY', { module: 'Master & akun / pemetaan menu', layers: ['UI'], roles: ['platform_admin', 'transporter', 'shipper_a'] });
  test.setTimeout(40 * 60_000);
  if (!getRoleCredentials('platform_admin')) block(info, 'no creds');
  const out: Record<string, unknown> = {};
  for (const r of ['platform_admin', 'transporter', 'shipper_a'] as RoleKey[]) { await v2Role(browser, r, out).catch((e) => { out[r] = { error: String(e).slice(0, 300) }; }); fs.writeFileSync(OUT, JSON.stringify(out, null, 1)); }
  for (const s of ['darat', 'laut'] as LegacySystem[]) { await legacySys(browser, s, out).catch((e) => { out[`legacy_${s}`] = { error: String(e).slice(0, 300) }; }); fs.writeFileSync(OUT, JSON.stringify(out, null, 1)); }
  declareStatus(info, 'PASSED', 'discovery');
});
