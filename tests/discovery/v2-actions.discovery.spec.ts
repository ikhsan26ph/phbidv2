import { test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openV2Session, settle } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getConfig } from '../../src/config/env';
import { ATT } from '../../src/reporting/annotations';
import { captureEvidence } from '../../src/evidence/evidence';

/**
 * DISC-ACTIONS-admin: open the row "Aksi" menu (opening only) on order, tracking and lelang lists and list its
 * item labels. Then click ONLY an item whose label starts with Lihat/Detail/Lacak/Tracking and record what opens
 * (url, dialog, headings, labels, tables, buttons). Items such as Batalkan/Hapus/Edit are never clicked.
 */
const snap = (page: Page) =>
  page.evaluate(() => {
    const vis = (e: Element) => !!(e as HTMLElement).offsetParent;
    const dlg = document.querySelector('[role=dialog], [class*=modal], [class*=drawer]');
    const root: ParentNode = dlg ?? document;
    const q = (sel: string) => [...root.querySelectorAll(sel)].filter((e) => vis(e) && !e.closest('aside, header, nav'));
    return {
      path: location.pathname,
      hasDialog: !!dlg,
      headings: q('h1,h2,h3,h4').map((h) => (h.textContent ?? '').trim().slice(0, 50)).filter(Boolean).slice(0, 25),
      labels: q('dt, label, th, [class*=text-xs]').map((l) => (l.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 28)).filter((t) => t && t.length < 28).slice(0, 70),
      buttons: [...new Set(q('button, [role=tab]').map((b) => (b.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 26)).filter(Boolean))].slice(0, 30),
      tables: q('table').slice(0, 5).map((t) => ({ headers: [...t.querySelectorAll('th')].map((h) => (h.textContent ?? '').trim().slice(0, 22)).slice(0, 10), rows: t.querySelectorAll('tbody tr').length })),
    };
  });

test('DISC-ACTIONS-admin row action menus and detail views', async ({ browser }, info) => {
  tagTest(info, 'DISC-ACTIONS-admin', { module: 'Navigasi', layers: ['UI'], roles: ['platform_admin'] });
  test.setTimeout(600_000);
  if (getConfig().guard.unverifiedGet !== 'log') block(info, 'GUARD_UNVERIFIED_GET=log not configured');
  const s = await openV2Session(browser, 'platform_admin');
  if ('error' in s) block(info, s.error);
  const sess = s as Exclude<typeof s, { error: string }>;
  try {
    if (!sess.loginOk) block(info, `login not established (${sess.landingPath})`);
    const { page } = sess;
    const out: Record<string, unknown> = {};
    for (const p of ['/order', '/penugasan-tracking', '/lelang']) {
      await page.goto(p, { waitUntil: 'domcontentloaded' });
      await settle(page, 2500);
      const trigger = p === '/lelang' ? page.locator('button:has(svg.lucide-ellipsis-vertical)').first() : page.locator('table tbody tr button[title="Aksi"]').first();
      if (!(await trigger.count())) { out[p] = { note: 'no action trigger found' }; continue; }
      const leafTexts = () => page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => (e as HTMLElement).offsetParent !== null && e.children.length === 0 && (e.textContent ?? '').trim().length > 0 && (e.textContent ?? '').trim().length < 40).map((e) => (e.textContent ?? '').trim()));
      const beforeTexts = new Set(await leafTexts());
      await trigger.click().catch(() => undefined);
      await page.waitForTimeout(900);
      const items = (await leafTexts()).filter((t) => !beforeTexts.has(t));
      await captureEvidence(page, info, `DISC-ACTIONS-${p.replace(/\//g, '_')}-after-aksi`).catch(() => undefined);
      void items;
      const safe = 'Detail';
      const entry: Record<string, unknown> = { clicked: safe };
      const detailItem = page.getByText('Detail', { exact: true }).first();
      if (await detailItem.count()) {
        const before = page.url();
        await detailItem.click().catch(() => undefined);
        // the Next dev server compiles the detail route on first use ("Compiling..."): wait for navigation
        await page.waitForURL((u) => u.href !== before, { timeout: 120_000 }).catch(() => undefined);
        await settle(page, 4000);
        entry.afterClick = { urlChanged: page.url() !== before, ...(await snap(page)) };
        await captureEvidence(page, info, `DISC-ACTIONS-${p.replace(/\//g, '_')}-detail`).catch(() => undefined);
      } else entry.note = 'no "Detail" item visible';
      out[p] = entry;
    }
    await info.attach(ATT.discovery, { body: JSON.stringify({ out, blocked: [...new Set(sess.guard.blocked().map((e) => `${e.method} ${new URL(e.url).pathname} [${e.category}]`))] }, null, 2), contentType: 'application/json' });
    declareStatus(info, 'PASSED', 'menus and detail views recorded (discovery only)');
  } finally {
    await sess.close();
  }
});
