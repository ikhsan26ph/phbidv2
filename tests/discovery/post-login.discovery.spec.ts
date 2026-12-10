import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '../../src/fixtures/test';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { captureEvidence } from '../../src/evidence/evidence';
import { ATT } from '../../src/reporting/annotations';
import type { RoleKey } from '../../src/config/env';

/**
 * DISC-NAV-<role>: read-only post-login discovery using the saved session (no new login).
 * Visits menu links by navigation only (no button clicks). Records structure and the API GETs
 * the pages make (method, path, status) — never response bodies or business data.
 * Runs with GUARD_UNVERIFIED_GET=log (user-approved 2026-11-17, provisional); non-GET and
 * risky-looking GETs remain blocked by the guard.
 */
const ROLES: RoleKey[] = ['platform_admin', 'shipper_a', 'transporter'];
const AUTH_DIR = path.resolve(__dirname, '..', '..', '.auth');

for (const role of ROLES) {
  test.describe(`post-login ${role}`, () => {
    // Runtime observation (2026-11-17): a saved session worked once, then POST /auth/refresh returned 401 on
    // the next run (suspected refresh-token rotation). The session is therefore written back after every use.
    let sessionStillValid = false;
    test.afterEach(async ({ context }) => {
      if (!sessionStillValid) return;
      const file = path.join(AUTH_DIR, `${role}.json`);
      await context.storageState({ path: file });
      fs.chmodSync(file, 0o600);
    });

    test.use({ storageState: fs.existsSync(path.join(AUTH_DIR, `${role}.json`)) ? path.join(AUTH_DIR, `${role}.json`) : undefined });

    test(`DISC-NAV-${role} navigation + API GET inventory`, async ({ page, guard, appConfig }, info) => {
      tagTest(info, `DISC-NAV-${role}`, { module: 'Navigasi', layers: ['UI', 'API'], roles: [role] });
      test.setTimeout(600_000);
      if (!fs.existsSync(path.join(AUTH_DIR, `${role}.json`))) block(info, `no saved session for ${role} (run AUTH-LOGIN first)`);
      if (appConfig.guard.unverifiedGet !== 'log') block(info, 'GUARD_UNVERIFIED_GET=log not approved/configured; pages render partially');

      const apiOrigin = new URL(appConfig.apiBaseUrl).origin;
      const calls = new Map<string, Set<number>>();
      page.on('response', (r) => {
        const u = new URL(r.url());
        if (u.origin !== apiOrigin) return;
        const key = `${r.request().method()} ${u.pathname.replace(/\/\d+(?=\/|$)/g, '/:id').replace(/\/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, '/:uuid')}`;
        (calls.get(key) ?? calls.set(key, new Set()).get(key)!).add(r.status());
      });

      const visit = async (href: string) => {
        await page.goto(href, { waitUntil: 'domcontentloaded' });
        await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
        // Runtime observation (2026-11-17): first visits on the Next dev server show a spinner for several
        // seconds (on-demand compile + auth/me). Wait for the shell (menu) and no spinner, then settle.
        await page
          .waitForFunction(() => document.querySelector('aside a[href], nav a[href]') && !document.querySelector('[class*="animate-spin"]'), undefined, { timeout: 40_000 })
          .catch(() => undefined);
        await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
        await page.waitForTimeout(1500);
        const u = new URL(page.url());
        const info2 = await page.evaluate(() => ({
          title: document.title,
          headings: [...document.querySelectorAll('h1, h2')].map((h) => (h.textContent ?? '').trim().slice(0, 80)).filter(Boolean).slice(0, 5),
          tableHeaders: [...document.querySelectorAll('table:first-of-type th')].map((h) => (h.textContent ?? '').trim().slice(0, 40)).filter(Boolean).slice(0, 20),
          tableCount: document.querySelectorAll('table').length,
          buttons: [...new Set([...document.querySelectorAll('main button, main a[role=button]')].map((b) => (b.textContent ?? '').trim().slice(0, 40)).filter(Boolean))].slice(0, 15),
        }));
        return { requested: href, finalPath: u.pathname, redirectedToLogin: u.pathname.startsWith('/login'), ...info2 };
      };

      const first = await visit('/');
      sessionStillValid = !first.redirectedToLogin;
      const links: Array<{ text: string; href: string }> = await page.evaluate(() => {
        const seen = new Set<string>();
        return [...document.querySelectorAll('aside a[href], nav a[href]')]
          .map((a) => ({ text: (a.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60), href: a.getAttribute('href') ?? '' }))
          .filter((l) => l.text && l.href.startsWith('/') && !seen.has(l.href) && seen.add(l.href));
      });
      await captureEvidence(page, info, `DISC-NAV-${role}-landing`);

      const pages = [first];
      for (const l of links) {
        const r = await visit(l.href);
        pages.push({ ...r, menuText: l.text } as typeof r);
      }
      await captureEvidence(page, info, `DISC-NAV-${role}-last`);

      await info.attach(ATT.discovery, {
        body: JSON.stringify(
          {
            role,
            pages,
            apiCalls: [...calls.entries()].map(([k, v]) => ({ call: k, statuses: [...v] })).sort((a, b) => a.call.localeCompare(b.call)),
            guardBlocked: [...new Set(guard.blocked().map((e) => `${e.method} ${e.category === 'third-party-origin' ? new URL(e.url).origin : ''}${new URL(e.url).pathname} [${e.category}]`))],
            guardLoggedUnverifiedGets: [...new Set(guard.events.filter((e) => e.category === 'unverified-api-get-logged').map((e) => new URL(e.url).pathname))],
          },
          null,
          2,
        ),
        contentType: 'application/json',
      });
      expect(guard.events.filter((e) => e.action === 'allow' && e.method !== 'GET' && e.category !== 'approved-auth-exception' && e.category !== 'cors-preflight' && e.method !== 'WEBSOCKET')).toEqual([]);
      declareStatus(info, 'PASSED', `Discovery only: visited ${pages.length} page(s). No application behaviour validated.`);
    });
  });
}
