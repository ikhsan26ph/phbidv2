import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import type { RoleKey } from '../../src/config/env';

/** STEP8-DETAIL-PROBE (read-only): for one row of each master page, list the row's Aksi menu items and what "Detail/Lihat" opens. Never clicks Edit/Hapus/Nonaktif. */
const PAGES: Array<[RoleKey, string]> = [['platform_admin', '/manajemen-vendor'], ['platform_admin', '/pengaturan-akun'], ['platform_admin', '/master/barang'], ['platform_admin', '/master/consignee'], ['platform_admin', '/master/kemasan'], ['platform_admin', '/master/pelabuhan'], ['platform_admin', '/master/pelayaran'], ['transporter', '/vendor-portal/master/sopir'], ['transporter', '/vendor-portal/master/armada'], ['transporter', '/vendor-portal/pengaturan-akun'], ['shipper_a', '/pengaturan-akun']];
test('STEP8-DETAIL-PROBE', async ({ browser }, info) => {
  tagTest(info, 'STEP8-DETAIL-PROBE', { module: 'V2 master detail pattern', layers: ['UI'], roles: ['platform_admin', 'transporter', 'shipper_a'] });
  test.setTimeout(20 * 60_000);
  const out: unknown[] = [];
  const sessions: Partial<Record<RoleKey, V2Session>> = {};
  for (const [role, p] of PAGES) {
    if (!sessions[role]) { const s = await openV2Session(browser, role); if ('error' in s) block(info, s.error); sessions[role] = s as V2Session; }
    const page = sessions[role]!.page;
    const api: string[] = [];
    const h = (r: import('@playwright/test').Response) => { if (r.url().includes('/api/') && !/notifications|system\/status|shipper-options/.test(r.url())) api.push(`${r.request().method()} ${r.status()} ${r.url().replace(/^https:\/\/[^/]+/, '').replace(/[0-9a-f-]{36}/g, '<id>')}`); };
    page.on('response', h);
    await page.goto(p, { waitUntil: 'domcontentloaded' }).catch(() => undefined);
    await settle(page, 2500);
    const rec: Record<string, unknown> = { role, p, inputs: await page.evaluate(() => [...document.querySelectorAll('input')].filter((i) => (i as HTMLElement).offsetParent).map((i) => i.getAttribute('placeholder'))) };
    const row = page.locator('tbody tr').filter({ hasText: /\w/ }).first();
    rec.row = (await row.innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 160);
    const act = row.locator('button[title="Aksi"], button[aria-label="Aksi"], button:has(svg.lucide-ellipsis), button:has(svg.lucide-ellipsis-vertical)').first();
    rec.hasAksi = (await act.count()) > 0;
    rec.rowButtons = await row.locator('button, a').evaluateAll((es) => es.map((e) => `${e.tagName}|${(e.textContent ?? '').trim()}|${e.getAttribute('title') ?? e.getAttribute('aria-label') ?? ''}|${(e as HTMLAnchorElement).href ?? ''}`));
    if (rec.hasAksi) {
      const before = await page.evaluate(() => document.body.innerText);
      await act.click().catch(() => undefined);
      await page.waitForTimeout(1000);
      const now = await page.evaluate(() => document.body.innerText);
      rec.menu = now.split('\n').map((x) => x.trim()).filter((l) => l && !before.includes(l)).slice(0, 10);
      const det = page.getByText(/^(Lihat Detail|Detail|Lihat)$/).filter({ visible: true }).first();
      if (await det.count()) {
        const a0 = api.length;
        await det.click().catch(() => undefined);
        await settle(page, 2500);
        rec.afterDetail = { url: page.url(), api: api.slice(a0), text: (await page.locator('body').innerText()).split('\n').filter((l) => !before.includes(l)).join(' | ').slice(0, 900) };
      }
      await page.keyboard.press('Escape').catch(() => undefined);
    }
    page.off('response', h);
    out.push(rec);
  }
  for (const s of Object.values(sessions)) await s!.close();
  fs.writeFileSync(path.resolve(__dirname, '../../data/extracts/step8-detail-probe.json'), JSON.stringify(out, null, 1));
  declareStatus(info, 'PASSED', 'probe');
});
