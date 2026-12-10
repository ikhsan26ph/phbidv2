import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
/** PHB-MASTER-RECHECK068 (READ-ONLY): re-check QC-068 on V2 list pages + Tambah forms (opened, never saved). */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
const PAGES = ['/master/provinsi', '/master/kota', '/master/kemasan', '/master/pelayaran'];
test('PHB-MASTER-RECHECK068', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-RECHECK068', { module: 'Recheck QC-068 (read-only)', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(10 * 60_000);
  const s = await openV2Session(browser, 'platform_admin'); if ('error' in s) block(info, s.error);
  const S = s as V2Session; const page = S.page; const out: Record<string, unknown> = {};
  for (const p of PAGES) {
    const rec: Record<string, unknown> = {};
    await page.goto(p, { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 3000);
    rec.list = await page.evaluate(() => {
      const vis = (e: Element) => (e as HTMLElement).offsetParent !== null && !e.closest('aside, nav');
      return {
        headers: [...document.querySelectorAll('th')].filter(vis).map((t) => (t.textContent ?? '').trim()),
        buttons: [...new Set([...document.querySelectorAll('button, a')].filter(vis).map((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 40))],
        imgsInTable: document.querySelectorAll('table img').length,
        firstRowCells: [...(document.querySelector('tbody tr')?.querySelectorAll('td') ?? [])].map((td) => `${(td.textContent ?? '').trim()}${td.querySelector('img') ? ' [IMG]' : ''}`),
      };
    });
    await page.screenshot({ path: path.join(DIR, `recheck068-${p.split('/').pop()}-list.png`) }).catch(() => undefined);
    const sz = page.locator('button:visible, [role=combobox]:visible').filter({ hasText: /^\s*(10|20)\s*$/ }).first();
    if (await sz.count()) { await sz.evaluate((e) => (e as HTMLElement).click()); await page.waitForTimeout(700); rec.pageSizes = await page.locator('[role=option]:visible').allInnerTexts(); await page.keyboard.press('Escape'); }
    const add = page.locator('button:visible, a:visible').filter({ hasText: /^\s*\+?\s*Tambah/ }).first();
    if (await add.count()) {
      await add.evaluate((e) => (e as HTMLElement).click()); await settle(page, 2000);
      rec.tambah = await page.evaluate(() => {
        const root = [...document.querySelectorAll('[role=dialog]')].filter((e) => (e as HTMLElement).offsetParent !== null).pop() ?? document.querySelector('main') ?? document.body;
        return { text: (root.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 500), accept: [...root.querySelectorAll('input[type=file]')].map((i) => i.getAttribute('accept')) };
      });
      await page.screenshot({ path: path.join(DIR, `recheck068-${p.split('/').pop()}-tambah.png`) }).catch(() => undefined);
    }
    out[p] = rec;
  }
  out.writes = S.writes.map((w) => `${w.method} ${w.path} ${w.status}`);
  fs.writeFileSync(path.join(DIR, 'recheck068.json'), JSON.stringify(out, null, 1));
  await S.close(); declareStatus(info, 'PASSED', 'discovery (read-only)');
});
