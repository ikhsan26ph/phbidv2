import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, tagTest } from '../../src/fixtures/status';
import type { RoleKey } from '../../src/config/env';

/** INVOICE-MENU (4 Dec, read-only): per role, is there an invoice link in the sidebar, and does /monitoring-invoice open with rows + Aksi menu items? */
const OUT = path.resolve(__dirname, '..', '..', 'data', 'extracts', 'invoice-menu-check.json');
const res: Record<string, unknown> = { at: new Date().toISOString() };
test.afterAll(() => fs.writeFileSync(OUT, JSON.stringify(res, null, 2)));
for (const role of ['shipper_a', 'platform_admin', 'transporter'] as RoleKey[]) {
  test(`INVOICE-MENU-${role}`, async ({ browser }, info) => {
    tagTest(info, `INVOICE-MENU-${role}`, { module: 'Invoice', layers: ['UI'], roles: [role] });
    test.setTimeout(5 * 60_000);
    const s = await openV2Session(browser, role);
    if ('error' in s) block(info, s.error);
    const v = s as V2Session; const page = v.page;
    await settle(page, 2500);
    // expand all sidebar groups
    for (const b of await page.locator('aside button').all()) await b.click({ timeout: 2000 }).catch(() => undefined);
    await page.waitForTimeout(800);
    const links = await page.evaluate(() => [...document.querySelectorAll('aside a')].map((a) => `${(a.textContent ?? '').trim()} -> ${a.getAttribute('href')}`));
    const invLinks = links.filter((l) => /invoice|keuangan|tagihan/i.test(l));
    await page.screenshot({ path: info.outputPath(`sidebar-${role}.png`), fullPage: true });
    const url = role === 'transporter' ? '/vendor-portal/monitoring-invoice' : '/monitoring-invoice';
    await page.goto(url, { waitUntil: 'domcontentloaded' }).catch(() => undefined);
    await settle(page, 3000);
    await page.waitForFunction(() => /\d/.test((document.querySelector('table tbody tr') as HTMLElement | null)?.innerText ?? ''), null, { timeout: 30_000 }).catch(() => undefined);
    const st = await page.evaluate(() => ({ path: location.pathname, h: (document.querySelector('h1,h2,h3,h4')?.textContent ?? '').trim(), unavailable: /Halaman Tidak Tersedia|tidak memiliki akses|403|404/i.test(document.body.innerText), rows: document.querySelectorAll('table tbody tr').length, firstRow: (document.querySelector('table tbody tr') as HTMLElement | null)?.innerText.replace(/\s+/g, ' ').slice(0, 160) ?? null }));
    await page.screenshot({ path: info.outputPath(`page-${role}.png`) });
    let aksi: string[] = [];
    const btn = page.locator('table tbody tr button[title="Aksi"], table tbody tr button[aria-label="Aksi"]').first();
    if (await btn.count()) { await btn.click().catch(() => undefined); await page.waitForTimeout(800); aksi = await page.evaluate(() => [...document.querySelectorAll('[role=menu] *, [role=menuitem], .dropdown-menu.show *, [class*=menu] button, [class*=menu] a, [class*=popover] *, [class*=dropdown] button')].map((e) => (e.textContent ?? '').trim()).filter((t) => t && t.length < 40)); aksi = [...new Set(aksi)]; await page.screenshot({ path: info.outputPath(`aksi-${role}.png`) }); }
    res[role] = { invLinks, links, page: st, aksi };
    await v.close();
  });
}
