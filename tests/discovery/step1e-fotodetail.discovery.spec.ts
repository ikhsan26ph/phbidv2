import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getRoleCredentials } from '../../src/config/env';

/** STEP1E (step 1): click only the "DETAIL"/"DATA DETAIL" view buttons on legacy tracking pages; record modal content + requests. Never EDIT. */
const DIR = path.resolve(__dirname, '..', '..', 'data', 'extracts');
const PAGES: Record<LegacySystem, string> = { darat: '/home/lihatdatatrackingpenugasan/1500', laut: '/home/lihatdatatracking/eGdud29BWlBnOEZYVjJlRWRhcnl3QT09' };
for (const sys of ['darat', 'laut'] as LegacySystem[]) {
  test(`STEP1E-${sys}`, async ({ browser }, info) => {
    tagTest(info, `STEP1E-${sys}`, { module: `Legacy ${sys} / foto tracking detail`, layers: ['UI'], roles: ['platform_admin'] });
    test.setTimeout(10 * 60_000);
    const creds = getRoleCredentials('platform_admin');
    if (!creds) block(info, 'no admin credentials');
    const { context, guard, baseUrl } = await newLegacyContext(browser, sys);
    const res: unknown[] = [];
    try {
      const page = await context.newPage();
      if (!(await legacyLogin(page, sys, baseUrl, creds!)).ok) block(info, 'login failed');
      await page.goto(new URL(PAGES[sys], baseUrl).href, { waitUntil: 'domcontentloaded' });
      await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
      const btns = page.getByText(sys === 'darat' ? /^\s*DETAIL\s*$/ : /^\s*DATA DETAIL\s*$/);
      const n = Math.min(await btns.count(), 3);
      for (let i = 0; i < n; i++) {
        const from = guard.events.length;
        const outer = await btns.nth(i).evaluate((e) => (e.closest('a,button,[onclick]') ?? e).outerHTML.slice(0, 400));
        await btns.nth(i).click({ timeout: 5000 }).catch(() => undefined);
        await page.waitForTimeout(3000);
        const modal = await page.evaluate(() => {
          const m = [...document.querySelectorAll('.modal.show, .modal[style*="block"], .modal.in')].pop() as HTMLElement | undefined;
          return m ? { text: m.innerText.slice(0, 1200), imgs: [...m.querySelectorAll('img')].map((x) => x.getAttribute('src') ?? '').slice(0, 20), links: [...m.querySelectorAll('a[href]')].map((a) => a.getAttribute('href') ?? '').slice(0, 20) } : null;
        });
        res.push({ i, outer, modal, requests: guard.events.slice(from).map((e) => `${e.method} ${e.url.slice(0, 200)} ${e.category}/${e.action}`).slice(0, 30) });
        await page.keyboard.press('Escape').catch(() => undefined);
        await page.waitForTimeout(800);
      }
    } finally { await context.close(); }
    fs.writeFileSync(path.join(DIR, `step1e-fotodetail-${sys}.json`), JSON.stringify(res, null, 2));
    declareStatus(info, 'PASSED', 'recorded');
  });
}
