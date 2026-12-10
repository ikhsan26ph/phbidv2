import { test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openV2Session, settle } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getConfig } from '../../src/config/env';
import { ATT } from '../../src/reporting/annotations';

/**
 * DISC-DETAIL2-admin: what opening an order shows (click on the order code only), what the filter
 * dropdowns offer, and which row buttons exist on the tracking and lelang lists (names only; none clicked
 * except the order-code button and dropdown openers). Structure only, no personal data.
 */
const snap = (page: Page) =>
  page.evaluate(() => {
    const vis = (e: Element) => !!(e as HTMLElement).offsetParent;
    const q = (sel: string, root: ParentNode = document) => [...root.querySelectorAll(sel)].filter(vis);
    const dlg = document.querySelector('[role=dialog], [class*=modal], [class*=drawer]');
    const root: ParentNode = dlg ?? document;
    return {
      path: location.pathname,
      hasDialog: !!dlg,
      headings: q('h1,h2,h3,h4', root).map((h) => (h.textContent ?? '').trim().slice(0, 50)).filter(Boolean).slice(0, 20),
      labels: q('dt, label, th', root).map((l) => (l.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 30)).filter(Boolean).slice(0, 50),
      buttons: [...new Set(q('button, [role=button], [role=tab]', root).map((b) => (b.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 28)).filter(Boolean))].slice(0, 30),
      tables: q('table', root).slice(0, 5).map((t) => ({ headers: [...t.querySelectorAll('th')].map((h) => (h.textContent ?? '').trim().slice(0, 24)).slice(0, 10), rows: t.querySelectorAll('tbody tr').length })),
      textLen: (root as Element).textContent?.length ?? 0,
    };
  });

test('DISC-DETAIL2-admin order detail, filter options, row buttons', async ({ browser }, info) => {
  tagTest(info, 'DISC-DETAIL2-admin', { module: 'Navigasi', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(480_000);
  if (getConfig().guard.unverifiedGet !== 'log') block(info, 'GUARD_UNVERIFIED_GET=log not configured');
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const sess = s as Exclude<typeof s, { error: string }>;
  try {
    if (!sess.loginOk) block(info, `login not established (${sess.landingPath})`);
    const { page } = sess;
    const out: Record<string, unknown> = {};
    await page.goto('/order', { waitUntil: 'domcontentloaded' });
    await settle(page, 2500);

    // filter panel + dropdown options (opening only)
    await page.getByRole('button', { name: 'Filter', exact: true }).first().click().catch(() => undefined);
    await page.waitForTimeout(800);
    const dropdowns: Record<string, string[]> = {};
    for (const label of ['Semua Jenis', 'Semua Tipe', 'Semua Metode', 'Semua Status']) {
      const btn = page.getByRole('button', { name: label }).first();
      if (await btn.count()) {
        await btn.click().catch(() => undefined);
        await page.waitForTimeout(600);
        dropdowns[label] = await page.evaluate(() => [...document.querySelectorAll('[role=option], [role=menuitem], [role=listbox] *, li')].filter((e) => (e as HTMLElement).offsetParent && e.children.length === 0).map((e) => (e.textContent ?? '').trim()).filter((t) => t && t.length < 40).slice(0, 14));
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
      }
    }
    out.filterDropdowns = dropdowns;
    out.filterPanel = await snap(page);

    // open one Laut and one Darat order by its code button
    for (const prefix of ['ORDL', 'ORDD']) {
      await page.goto('/order', { waitUntil: 'domcontentloaded' });
      await settle(page, 2500);
      const code = page.getByRole('button', { name: new RegExp(`^${prefix}\\d+$`) }).first();
      const label = (await code.textContent().catch(() => '')) ?? '';
      const before = page.url();
      await code.click().catch(() => undefined);
      await page.waitForTimeout(3500);
      await settle(page, 2000);
      out[`orderDetail_${prefix}`] = { code: label, urlChanged: page.url() !== before, ...(await snap(page)) };
    }

    // tracking and lelang row buttons (names only)
    for (const p of ['/penugasan-tracking', '/lelang']) {
      await page.goto(p, { waitUntil: 'domcontentloaded' });
      await settle(page, 2500);
      out[`rowButtons_${p}`] = await page.evaluate(() => [...document.querySelectorAll('table tbody tr')].slice(0, 2).map((r) => [...r.querySelectorAll('button, a, [role=button]')].map((b) => ((b.textContent ?? '').trim().replace(/\s+/g, ' ') || (b.getAttribute('aria-label') ?? '') || b.tagName).slice(0, 28))));
    }
    await info.attach(ATT.discovery, { body: JSON.stringify({ out, blocked: [...new Set(sess.guard.blocked().map((e) => `${e.method} ${new URL(e.url).pathname} [${e.category}]`))] }, null, 2), contentType: 'application/json' });
    declareStatus(info, 'PASSED', 'structure recorded (discovery only)');
  } finally {
    await sess.close();
  }
});
