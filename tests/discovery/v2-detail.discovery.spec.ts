import { test } from '@playwright/test';
import { openV2Session, settle } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getConfig } from '../../src/config/env';
import { ATT } from '../../src/reporting/annotations';

/**
 * DISC-DETAIL-<role>: structure of V2 list/detail pages needed for the rehearsal scenarios
 * (inputs, buttons, row links, detail headings/labels). Navigation only; no button clicks, no typing.
 * Records structure and ids/links, no personal data.
 */
const PAGES: Record<string, string[]> = {
  platform_admin: ['/order', '/lelang', '/penugasan-tracking'],
  transporter: ['/vendor-portal/order', '/vendor-portal/monitoring-invoice', '/penugasan-tracking'],
};

for (const role of ['platform_admin', 'transporter'] as const) {
  test(`DISC-DETAIL-${role} list and detail page structure`, async ({ browser }, info) => {
    tagTest(info, `DISC-DETAIL-${role}`, { module: 'Navigasi', layers: ['UI'], roles: [role] });
    test.setTimeout(480_000);
    if (getConfig().guard.unverifiedGet !== 'log') block(info, 'GUARD_UNVERIFIED_GET=log not configured');
    const s = await openV2Session(browser, role);
    if ('error' in s) block(info, s.error);
    const sess = s as Exclude<typeof s, { error: string }>;
    try {
      if (!sess.loginOk) block(info, `login ${role} not established (${sess.landingPath})`);
      const { page } = sess;
      const struct = () =>
        page.evaluate(() => {
          const inShell = (e: Element) => !!e.closest('aside, header, nav');
          const q = (sel: string) => [...document.querySelectorAll(sel)].filter((e) => !inShell(e));
          return {
            path: location.pathname,
            headings: q('h1,h2,h3').map((h) => (h.textContent ?? '').trim().slice(0, 60)).filter(Boolean).slice(0, 12),
            inputs: q('input, select, textarea').map((e) => `${e.tagName.toLowerCase()}[${e.getAttribute('type') ?? ''}] ph="${e.getAttribute('placeholder') ?? ''}" name="${e.getAttribute('name') ?? ''}"`).slice(0, 14),
            buttons: [...new Set(q('button, [role=button], a.btn').map((b) => (b.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 30)).filter(Boolean))].slice(0, 24),
            tabs: q('[role=tab]').map((t) => (t.textContent ?? '').trim().slice(0, 30)).slice(0, 10),
            tableHeaders: q('table th').map((h) => (h.textContent ?? '').trim().slice(0, 30)).filter(Boolean).slice(0, 14),
            rowCount: q('table tbody tr').length,
            rowLinks: q('table tbody a[href]').slice(0, 6).map((a) => `${(a.textContent ?? '').trim().slice(0, 18)} -> ${a.getAttribute('href')}`),
            rowClickable: q('table tbody tr').slice(0, 2).map((r) => `${r.getAttribute('role') ?? ''}|cursor:${getComputedStyle(r).cursor}|onclick:${r.getAttribute('onclick') ? 'yes' : 'no'}`),
            labels: q('dt, label').map((l) => (l.textContent ?? '').trim().slice(0, 30)).filter(Boolean).slice(0, 25),
            textLen: (document.body.textContent ?? '').length,
          };
        });
      const out: unknown[] = [];
      for (const p of PAGES[role]) {
        await page.goto(p, { waitUntil: 'domcontentloaded' });
        await settle(page, 2500);
        const list = await struct();
        const first = list.rowLinks[0]?.split(' -> ')[1];
        let detail: unknown = null;
        if (first && first.startsWith('/')) {
          await page.goto(first, { waitUntil: 'domcontentloaded' });
          await settle(page, 3000);
          detail = await struct();
        }
        out.push({ page: p, list, detailHref: first ?? null, detail });
      }
      await info.attach(ATT.discovery, { body: JSON.stringify({ role, out, blocked: [...new Set(sess.guard.blocked().map((e) => `${e.method} ${new URL(e.url).pathname} [${e.category}]`))] }, null, 2), contentType: 'application/json' });
      declareStatus(info, 'PASSED', 'structure recorded (discovery only)');
    } finally {
      await sess.close();
    }
  });
}
