import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import type { RoleKey } from '../../src/config/env';

/** PHB-MASTER-RELFORMS (read-only session: writes are blocked by the guard). Maps the forms needed for relation tests:
 * Master Barang (tambah), Buat Lelang (spot), Buat Lelang Kontrak, transporter penawaran on a Laut lelang. Output: relforms.json */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
async function snap(page: Page) {
  return page.evaluate(() => {
    const vis = (e: Element) => (e as HTMLElement).offsetParent !== null && !e.closest('aside, header');
    return {
      url: location.pathname,
      labels: [...document.querySelectorAll('label')].filter(vis).map((l) => (l.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean),
      buttons: [...new Set([...document.querySelectorAll('button, a')].filter(vis).map((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 50))],
      placeholders: [...document.querySelectorAll('input, textarea')].filter(vis).map((i) => `${(i as HTMLInputElement).type}:${i.getAttribute('placeholder') ?? ''}`),
      headings: [...document.querySelectorAll('h1,h2,h3,h4')].filter(vis).map((h) => (h.textContent ?? '').trim()),
      tableHeaders: [...document.querySelectorAll('table th')].filter(vis).map((h) => (h.textContent ?? '').trim()),
    };
  });
}
test('PHB-MASTER-RELFORMS', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-RELFORMS', { module: 'Spek PHB001-003: peta form relasi (read-only)', layers: ['UI'], roles: ['platform_admin', 'shipper_a', 'transporter'] });
  test.setTimeout(20 * 60_000);
  const out: Record<string, unknown> = { at: new Date().toISOString() };
  const sessions = new Map<RoleKey, V2Session>();
  const get = async (r: RoleKey) => { if (!sessions.has(r)) { const s = await openV2Session(browser, r); if ('error' in s) block(info, s.error); sessions.set(r, s as V2Session); } return sessions.get(r)!; };
  const visit = async (role: RoleKey, key: string, url: string, click?: RegExp) => {
    const s = await get(role); const page = s.page; const apis: string[] = [];
    const on = (r: import('@playwright/test').Response) => { if (r.url().includes('/api/')) apis.push(`${r.request().method()} ${r.status()} ${r.url().replace(/^https:\/\/[^/]+/, '').slice(0, 120)}`); };
    page.on('response', on);
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded' }); await settle(page, 2500);
      if (click) { const b = page.locator('button:not(aside *), a:not(aside *)').filter({ hasText: click }).first(); if (await b.count()) { await b.click().catch(() => undefined); await settle(page, 2500); } }
      out[key] = { ...(await snap(page)), apis: [...new Set(apis)].slice(0, 40) };
      await page.screenshot({ path: path.join(DIR, `relforms-${key}.png`), fullPage: true }).catch(() => undefined);
    } catch (e) { out[key] = { error: String(e).slice(0, 200) }; }
    page.off('response', on);
    fs.writeFileSync(path.join(DIR, 'relforms.json'), JSON.stringify(out, null, 1));
  };
  await visit('shipper_a', 'shipper-barang', '/master/barang');
  await visit('shipper_a', 'shipper-barang-tambah', '/master/barang', /Tambah/);
  await visit('platform_admin', 'admin-barang', '/master/barang');
  await visit('platform_admin', 'admin-barang-tambah', '/master/barang', /Tambah/);
  await visit('shipper_a', 'shipper-lelang-buat', '/lelang/buat');
  await visit('shipper_a', 'shipper-lelang-kontrak-buat', '/lelang-kontrak/buat');
  await visit('shipper_a', 'shipper-order-buat', '/order/buat');
  await visit('transporter', 'vendor-lelang', '/vendor-portal/lelang');
  await visit('transporter', 'vendor-penawaran', '/vendor-portal/penawaran');
  await visit('transporter', 'vendor-jadwal', '/vendor-portal/jadwal');
  out.writes = [...sessions.values()].flatMap((s) => s.writes.map((w) => `${s.role} ${w.method} ${w.path}`));
  fs.writeFileSync(path.join(DIR, 'relforms.json'), JSON.stringify(out, null, 1));
  for (const s of sessions.values()) await s.close();
  declareStatus(info, 'PASSED', 'discovery');
});
