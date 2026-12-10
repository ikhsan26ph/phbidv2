import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '../../src/fixtures/test';
import { addFinding, block, declareStatus, tagTest } from '../../src/fixtures/status';
import { LoginPage } from '../../src/pages/LoginPage';
import { captureEvidence } from '../../src/evidence/evidence';
import { ATT } from '../../src/reporting/annotations';
import type { RoleKey } from '../../src/config/env';

/**
 * AUTH-LOGIN-<role>: ONE login attempt per role (no retries), approved by the user on 2026-11-17.
 * Allowed POSTs are exactly those listed in AUTH_POST_EXCEPTIONS (auth/login, auth/refresh).
 * Session state is saved to .auth/<role>.json (git-ignored, mode 600).
 * Nothing is clicked after login; only the visible navigation links are read.
 * shipper_b is excluded until the user confirms the (apparently truncated) username.
 */
const ROLES: RoleKey[] = ['platform_admin', 'shipper_a', 'transporter'];
const AUTH_DIR = path.resolve(__dirname, '..', '..', '.auth');

for (const role of ROLES) {
  test(`AUTH-LOGIN-${role} single login attempt + landing discovery`, async ({ page, context, guard, requireRole }, info) => {
    tagTest(info, `AUTH-LOGIN-${role}`, { module: 'Autentikasi', layers: ['UI', 'API'], roles: [role] });
    const creds = requireRole(role); // BLOCKED when creds or auth approval are missing

    let loginStatus: number | undefined;
    page.on('response', (r) => {
      if (r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/auth/login')) loginStatus = r.status();
    });

    const login = new LoginPage(page);
    await login.goto();
    await login.fillCredentials(creds.username, creds.password);
    await login.submit();
    await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20_000 }).catch(() => undefined);
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);

    const landing = new URL(page.url());
    await captureEvidence(page, info, `AUTH-LOGIN-${role}-landing`);

    const nav = await page.evaluate(() => {
      const seen = new Set<string>();
      return [...document.querySelectorAll('aside a[href], nav a[href]')]
        .map((a) => ({ text: (a.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60), href: a.getAttribute('href') ?? '' }))
        .filter((l) => l.text && !seen.has(l.text + l.href) && seen.add(l.text + l.href));
    });
    const alerts = (await page.locator('[role=alert]').allInnerTexts()).map((t) => t.slice(0, 160)).filter(Boolean);

    await info.attach(ATT.discovery, {
      body: JSON.stringify(
        {
          role,
          loginResponseStatus: loginStatus ?? null,
          landingPath: landing.pathname,
          title: await page.title(),
          nav,
          alerts,
          guardBlocked: guard.blocked().map((e) => ({ m: e.method, c: e.category, u: e.url })),
          guardSummary: guard.summary(),
        },
        null,
        2,
      ),
      contentType: 'application/json',
    });

    const loggedIn = !landing.pathname.startsWith('/login') && loginStatus !== undefined && loginStatus < 400;
    if (!loggedIn) {
      addFinding(info, {
        rootCauseKey: `login-not-established-${role}`,
        classification: 'AUTH_ISSUE',
        title: `Login ${role} tidak berhasil (HTTP ${loginStatus ?? 'tanpa respons'}, halaman akhir ${landing.pathname}); satu percobaan, tidak diulang`,
        references: [`AUTH-LOGIN-${role}`],
        source: 'runtime',
        notes: 'Penyebab belum diketahui: kredensial, perbedaan akun V2, atau efek guard (GET API belum terverifikasi diblokir).',
      });
      block(info, `login for ${role} not established (login HTTP ${loginStatus ?? 'none'}, ended at ${landing.pathname})`);
    }

    fs.mkdirSync(AUTH_DIR, { recursive: true, mode: 0o700 });
    const file = path.join(AUTH_DIR, `${role}.json`);
    await context.storageState({ path: file });
    fs.chmodSync(file, 0o600);
    expect(loggedIn).toBe(true);
    declareStatus(info, 'PASSED', `Login ${role}: HTTP ${loginStatus}, landed on ${landing.pathname}. Session saved to .auth/${role}.json.`);
  });
}
