import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { addFinding, declareStatus, tagTest, block } from '../../src/fixtures/status';
import { captureEvidence } from '../../src/evidence/evidence';
import { ATT } from '../../src/reporting/annotations';
import { getConfig, getRoleCredentials, type RoleKey } from '../../src/config/env';

/**
 * LEG-LOGIN-<system>-<role>: ONE login attempt per account per legacy system (approved by the user
 * 2026-11-17: "13 ya", accounts valid in both legacy systems). No retries. Only the exact legacy
 * login URLs in AUTH_POST_EXCEPTIONS are allowed. Session saved to .auth/legacy-<system>-<role>.json.
 * Only the landing page is read (internal links collected, nothing clicked).
 */
const ROLES: RoleKey[] = ['platform_admin', 'shipper_a', 'transporter'];
const AUTH_DIR = path.resolve(__dirname, '..', '..', '.auth');

for (const sys of ['laut', 'darat'] as LegacySystem[]) {
  for (const role of ROLES) {
    test(`LEG-LOGIN-${sys}-${role} single login attempt`, async ({ browser }, info) => {
      tagTest(info, `LEG-LOGIN-${sys}-${role}`, { module: `Legacy ${sys} / Login`, layers: ['UI'], roles: [role] });
      test.setTimeout(120_000);
      const cfg = getConfig();
      const creds = getRoleCredentials(role);
      if (!creds) block(info, `credentials for ${role} not configured`);
      if (!cfg.guard.authPostApproved || !cfg.guard.authExceptions.some((e) => /prahu-hub\.com\/user\/do_?login\//.test(e.url))) block(info, 'legacy login POST not approved/configured in AUTH_POST_EXCEPTIONS');

      const { context, guard, baseUrl } = await newLegacyContext(browser, sys);
      try {
        const page = await context.newPage();
        let loginStatus: number | undefined;
        page.on('response', (r) => {
          if (r.request().method() === 'POST' && /\/user\/do_?login\//.test(new URL(r.url()).pathname)) loginStatus = r.status();
        });
        await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 });
        await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
        await page.locator('#email').fill(creds!.username);
        await page.locator('#password').fill(creds!.password);
        await expect(page.locator('#email')).toHaveValue(creds!.username, { timeout: 3000 });
        await page.locator('button[type=submit]').first().click();
        await page.waitForURL((u) => !/\/user\/login\/?$/.test(u.pathname), { timeout: 25_000 }).catch(() => undefined);
        await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);

        const landing = new URL(page.url());
        await captureEvidence(page, info, `LEG-LOGIN-${sys}-${role}-landing`).catch(() => undefined);
        const links = await page.evaluate(() => {
          const seen = new Set<string>();
          return [...document.querySelectorAll('a[href]')]
            .map((a) => ({ text: (a.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 50), href: (a as HTMLAnchorElement).pathname }))
            .filter((l) => l.href && l.href !== '/' && !seen.has(l.href) && seen.add(l.href))
            .slice(0, 120);
        });
        const alerts = (await page.locator('.alert, [role=alert], .toast, .swal2-popup').allInnerTexts()).map((t) => t.trim().slice(0, 160)).filter(Boolean);

        await info.attach(ATT.discovery, {
          body: JSON.stringify({ system: sys, role, loginHttpStatus: loginStatus ?? null, landingPath: landing.pathname, title: await page.title(), alerts, links, guardBlocked: [...new Set(guard.blocked().map((e) => `${e.method} ${new URL(e.url).origin}${new URL(e.url).pathname} [${e.category}]`))] }, null, 2),
          contentType: 'application/json',
        });

        const loggedIn = !/\/user\/login\/?$/.test(landing.pathname) && !/do_?login/.test(landing.pathname);
        if (!loggedIn) {
          addFinding(info, {
            rootCauseKey: `legacy-login-not-established-${sys}-${role}`,
            classification: 'AUTH_ISSUE',
            title: `Login legacy ${sys} (${role}) tidak berhasil; halaman akhir ${landing.pathname}; satu percobaan, tidak diulang`,
            references: [`LEG-LOGIN-${sys}-${role}`],
            source: 'runtime',
            notes: 'Penyebab belum diketahui: kredensial berbeda di legacy, tantangan Cloudflare, atau POST tambahan yang diblokir guard.',
          });
          block(info, `legacy ${sys} login for ${role} not established (ended at ${landing.pathname})`);
        }
        fs.mkdirSync(AUTH_DIR, { recursive: true, mode: 0o700 });
        const f = path.join(AUTH_DIR, `legacy-${sys}-${role}.json`);
        await context.storageState({ path: f });
        fs.chmodSync(f, 0o600);
        declareStatus(info, 'PASSED', `Legacy ${sys} login ${role}: landed on ${landing.pathname}. Session saved.`);
      } finally {
        await context.close();
      }
    });
  }
}
