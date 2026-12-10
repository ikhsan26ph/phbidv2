import { test, expect } from '@playwright/test';
import { newLegacyContext, type LegacySystem } from '../../src/fixtures/legacy';
import { declareStatus, tagTest } from '../../src/fixtures/status';
import { captureEvidence } from '../../src/evidence/evidence';
import { ATT } from '../../src/reporting/annotations';
import { getConfig } from '../../src/config/env';

/**
 * LEG-OBS-<system>: observe the legacy login page and the login request using SYNTHETIC credentials.
 * No real account is used. The login POST is blocked by the guard (no exception for it yet), so it
 * never reaches the legacy server. Records form structure, blocked requests, third-party origins.
 */
for (const sys of ['laut', 'darat'] as LegacySystem[]) {
  test(`LEG-OBS-${sys} login page + login request (synthetic credentials, POST blocked)`, async ({ browser }, info) => {
    tagTest(info, `LEG-OBS-${sys}`, { module: `Legacy ${sys} / Login`, layers: ['UI'] });
    test.setTimeout(120_000);
    const { context, guard, baseUrl } = await newLegacyContext(browser, sys);
    try {
      const page = await context.newPage();
      const resp = await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 });
      await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
      const loginUrl = new URL(page.url());

      const form = await page.evaluate(() => ({
        title: document.title,
        forms: [...document.querySelectorAll('form')].map((f) => ({ action: f.getAttribute('action'), method: f.getAttribute('method') })),
        inputs: [...document.querySelectorAll('input, select, textarea')].map((e) => ({ type: e.getAttribute('type'), name: e.getAttribute('name'), id: e.getAttribute('id'), placeholder: e.getAttribute('placeholder') })),
        buttons: [...document.querySelectorAll('button, input[type=submit], a.btn')].map((b) => ({ text: (b.textContent ?? (b as HTMLInputElement).value ?? '').trim().slice(0, 40), type: b.getAttribute('type') })),
        links: [...document.querySelectorAll('a[href]')].map((a) => ({ t: (a.textContent ?? '').trim().slice(0, 30), h: a.getAttribute('href') })).slice(0, 15),
      }));

      const pw = page.locator('input[type=password]').first();
      const user = page.locator('input[type=text]:visible, input[type=email]:visible, input:not([type]):visible').first();
      const submit = page.locator('button[type=submit], input[type=submit], button:has-text("Login"), button:has-text("Masuk")').first();
      let clicked = false;
      if ((await pw.count()) && (await user.count())) {
        await user.fill('qa.probe@example.invalid');
        await pw.fill('not-a-real-password');
        await submit.click({ timeout: 10_000 }).then(() => (clicked = true)).catch(() => undefined);
        await page.waitForTimeout(3000);
      }
      await captureEvidence(page, info, `LEG-OBS-${sys}-login`).catch(() => undefined);

      const third = new Map<string, number>();
      for (const e of guard.events.filter((e) => e.category === 'third-party-origin')) third.set(new URL(e.url).origin, (third.get(new URL(e.url).origin) ?? 0) + 1);
      await info.attach(ATT.discovery, {
        body: JSON.stringify({
          system: sys,
          startUrl: baseUrl,
          documentStatus: resp?.status() ?? null,
          loginPage: loginUrl.origin + loginUrl.pathname,
          form,
          submitClicked: clicked,
          blockedNonGet: guard.events.filter((e) => e.category === 'non-read-only-method').map((e) => ({ m: e.method, url: e.url })),
          otherBlocked: guard.events.filter((e) => e.action === 'block' && e.category !== 'non-read-only-method' && e.category !== 'third-party-origin').map((e) => ({ m: e.method, c: e.category, url: e.url })),
          thirdPartyOrigins: [...third.entries()].map(([origin, n]) => ({ origin, requests: n })),
          authExceptionsConfigured: getConfig().guard.authExceptions.map((e) => `${e.method} ${new URL(e.url).origin}${new URL(e.url).pathname}`),
        }, null, 2),
        contentType: 'application/json',
      });
      expect(guard.events.filter((e) => e.action === 'allow' && e.method !== 'GET' && e.method !== 'WEBSOCKET' && e.category !== 'approved-auth-exception' && e.category !== 'cors-preflight')).toEqual([]);
      declareStatus(info, 'PASSED', `Legacy ${sys} login page observed with synthetic credentials; nothing sent to the server.`);
    } finally {
      await context.close();
    }
  });
}
