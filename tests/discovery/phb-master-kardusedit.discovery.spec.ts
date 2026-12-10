import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
/** PHB-MASTER-KARDUSEDIT (READ-ONLY): open Edit for migrated kemasan in V2, record in-use popup + name field state. Never saves. */
const DIR = path.resolve(__dirname, '../../data/extracts/phb-master');
test('PHB-MASTER-KARDUSEDIT', async ({ browser }, info) => {
  tagTest(info, 'PHB-MASTER-KARDUSEDIT', { module: 'Recheck QC-077 (read-only)', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(10 * 60_000);
  const s = await openV2Session(browser, 'platform_admin'); if ('error' in s) block(info, s.error);
  const S = s as V2Session; const page = S.page; const out: Record<string, unknown> = {};
  for (const nm of ['KARDUS', 'SAK', 'KARTON']) {
    await page.goto('/master/kemasan', { waitUntil: 'domcontentloaded', timeout: 90_000 }); await settle(page, 2500);
    await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /^\s*Tampilkan|^\s*20\s*$/.test(x.textContent ?? '')); void b; });
    // find row by exact name across pages (2 pages max)
    let found = false;
    for (let pg = 1; pg <= 3 && !found; pg++) {
      found = await page.evaluate((n) => {
        const td = [...document.querySelectorAll('td')].find((t) => (t.textContent ?? '').trim() === n);
        if (!td) return false; const btn = td.closest('tr')?.querySelector('button'); (btn as HTMLElement | null)?.click(); return !!btn;
      }, nm);
      if (!found) { const nx = page.locator('button:visible').filter({ hasText: new RegExp(`^\\s*${pg + 1}\\s*$`) }).last(); if (await nx.count()) { await nx.evaluate((e) => (e as HTMLElement).click()); await settle(page, 1500); } else break; }
    }
    await page.waitForTimeout(1500);
    const r = await page.evaluate(() => {
      const d = [...document.querySelectorAll('[role=dialog], [role=alertdialog]')].filter((e) => (e as HTMLElement).offsetParent !== null).pop();
      const inp = d?.querySelector('input[type=text], input:not([type])') as HTMLInputElement | null;
      return { dialog: (d?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 300), nameDisabled: inp ? inp.disabled || inp.readOnly : null };
    });
    await page.screenshot({ path: path.join(DIR, `kardusedit-${nm}.png`) }).catch(() => undefined);
    out[nm] = { found, ...r };
    await page.keyboard.press('Escape');
  }
  out.writes = S.writes.map((w) => `${w.method} ${w.path} ${w.status}`);
  fs.writeFileSync(path.join(DIR, 'kardusedit.json'), JSON.stringify(out, null, 1));
  await S.close(); declareStatus(info, 'PASSED', 'discovery (read-only)');
});
