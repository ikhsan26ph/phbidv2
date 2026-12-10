import { test, expect } from '../../src/fixtures/test';
import { declareStatus, tagTest } from '../../src/fixtures/status';
import { LoginPage } from '../../src/pages/LoginPage';
import { ATT } from '../../src/reporting/annotations';
import { captureEvidence } from '../../src/evidence/evidence';

/**
 * DISC-02: learn what the Login button does, using SYNTHETIC credentials only
 * (no real account is touched). The guard has no auth exception here, so any login POST is
 * aborted in the browser. Every non-asset request is recorded as method + path + query KEY names
 * (never values, never bodies).
 */
test('DISC-02 observe login submit behaviour (synthetic credentials, POST blocked)', async ({ page, guard, appConfig }, info) => {
  tagTest(info, 'DISC-02', { module: 'Autentikasi', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.skip(appConfig.guard.authExceptions.some((e) => /login|signin|sign-in/i.test(e.url)), 'DISC-02 relies on the login POST being blocked; login URL is already allowlisted');

  const seen: Array<{ m: string; path: string; queryKeys: string[]; type: string }> = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/_next/') || r.resourceType() === 'image' || r.resourceType() === 'font') return;
    seen.push({ m: r.method(), path: u.origin + u.pathname, queryKeys: [...u.searchParams.keys()], type: r.resourceType() });
  });

  const login = new LoginPage(page);
  await login.goto();
  const urlBefore = page.url();
  await login.fillCredentials('qa.probe@example.invalid', 'not-a-real-password');
  seen.length = 0; // only record what the click causes
  await login.submit();
  await page.waitForTimeout(2500);
  await captureEvidence(page, info, 'DISC-02-after-login-click');

  const after = new URL(page.url());
  const alerts = await page.locator('[role=alert], [class*=toast], [class*=Toast], [class*=error]').allInnerTexts();
  await info.attach(ATT.discovery, {
    body: JSON.stringify({ urlBefore, urlAfterPath: after.origin + after.pathname, urlAfterQueryKeys: [...after.searchParams.keys()], requestsAfterClick: seen, guardBlocked: guard.blocked().map((e) => ({ m: e.method, c: e.category, u: e.url })), visibleAlerts: alerts.map((a) => a.slice(0, 200)) }, null, 2),
    contentType: 'application/json',
  });
  expect(guard.blocked().every((e) => e.action === 'block')).toBe(true);
  declareStatus(info, 'PASSED', `After click: ${seen.length} non-asset request(s); blocked by guard: ${guard.blocked().length}. Synthetic credentials only.`);
});
