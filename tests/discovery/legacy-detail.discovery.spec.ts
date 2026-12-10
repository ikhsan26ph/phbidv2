import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { legacyLogin } from '../../src/fixtures/legacy-login';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getRoleCredentials } from '../../src/config/env';

/**
 * DISC-LEG-DETAIL (GET only, legacy): where the legacy order detail page is and how it is laid out.
 * Reads the action-menu links of the first list rows (no click on action buttons), opens one detail URL
 * by GET, records the text structure (digits masked) and the requests the page makes (guard decisions).
 */
const LIST: Record<LegacySystem, string> = { laut: '/order/orderlist', darat: '/orderlist' };

for (const sys of ['laut', 'darat'] as LegacySystem[]) {
  test(`DISC-LEG-DETAIL-${sys}`, async ({ browser }, info) => {
    tagTest(info, `DISC-LEG-DETAIL-${sys}`, { module: `Legacy ${sys} / Detail order`, layers: ['UI'], roles: ['platform_admin'] });
    test.setTimeout(300_000);
    const creds = getRoleCredentials('platform_admin');
    if (!creds) block(info, 'no admin credentials');
    const { context, guard, baseUrl } = await newLegacyContext(browser, sys);
    const out: Record<string, unknown> = {};
    try {
      const page = await context.newPage();
      const li = await legacyLogin(page, sys, baseUrl, creds!);
      if (!li.ok) block(info, `legacy ${sys} login failed (${li.landing})`);
      await page.goto(new URL(LIST[sys], baseUrl).href, { waitUntil: 'domcontentloaded' });
      await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined);
      await page.waitForTimeout(2500);
      out.rowLinks = await page.evaluate(() =>
        [...document.querySelectorAll('table tbody tr')].slice(0, 3).map((tr) => ({
          text: (tr.textContent ?? '').replace(/\s+/g, ' ').slice(0, 120).replace(/\d/g, '#'),
          links: [...tr.querySelectorAll('a[href], [onclick], [data-href], [data-url]')].map((a) => ({
            label: (a.textContent ?? '').trim().slice(0, 30),
            href: a.getAttribute('href') ?? a.getAttribute('data-href') ?? a.getAttribute('data-url') ?? '',
            onclick: (a.getAttribute('onclick') ?? '').slice(0, 120),
          })),
        })),
      );
      const links = (out.rowLinks as Array<{ links: Array<{ label: string; href: string; onclick: string }> }>).flatMap((r) => r.links);
      const det = links.find((l) => /detail/i.test(l.href) || /detail/i.test(l.label) || /detail/i.test(l.onclick));
      out.detailCandidate = det ?? null;
      const forced = process.env[`LEG_DETAIL_${sys.toUpperCase()}`];
      const href = forced ? `${sys === 'laut' ? 'order' : 'orderlist'}/orderdetail/${forced}` : det?.href && !det.href.startsWith('javascript') && det.href !== '#' ? det.href : (det?.onclick.match(/['"]([^'"]*detail[^'"]*)['"]/i) ?? [])[1];
      if (href) {
        const from = guard.events.length;
        await page.goto(new URL(href, baseUrl).href, { waitUntil: 'domcontentloaded' });
        await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined);
        await page.waitForTimeout(3000);
        out.detailPath = new URL(page.url()).pathname.replace(/[A-Za-z0-9_-]{16,}/g, '<id>');
        // show collapsed panels (client-side class/style change only, no request)
        await page.evaluate(() => document.querySelectorAll('.collapse, .tab-pane, [style*="display: none"]').forEach((e) => { e.classList.add('show', 'active'); (e as HTMLElement).style.display = 'block'; }));
        await page.waitForTimeout(500);
        const text = await page.evaluate(() => document.body.innerText);
        out.detailLines = text.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 400).map((x) => x.slice(0, 80).replace(/\d/g, '#'));
        out.detailRequests = [...new Set(guard.events.slice(from).map((e) => `${e.method} ${new URL(e.url).pathname.replace(/[A-Za-z0-9_-]{16,}/g, '<id>')} ${e.action}`))].slice(0, 40);
        out.tables = await page.evaluate(() => [...document.querySelectorAll('table')].map((t) => [...t.querySelectorAll('th')].map((th) => (th.textContent ?? '').trim()).slice(0, 15)));
      }
      fs.writeFileSync(path.resolve(__dirname, `../../data/extracts/discovery-legacy-detail-${sys}.json`), JSON.stringify(out, null, 2));
      declareStatus(info, 'PASSED', 'recorded');
    } finally {
      await context.close();
    }
  });
}
