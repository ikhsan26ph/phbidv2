import { test, expect } from '../../src/fixtures/test';
import { declareStatus, tagTest } from '../../src/fixtures/status';
import { captureEvidence } from '../../src/evidence/evidence';
import { ATT } from '../../src/reporting/annotations';
import { redactUrl } from '../../src/safety/redact';

/**
 * DISC-01: observe the public login page WITHOUT entering or submitting anything.
 * Records form structure, links and the requests the page attempts (guard log).
 * This is discovery, not functional validation of the application.
 */
test('DISC-01 login page structure (no credentials submitted)', async ({ page, guard }, info) => {
  tagTest(info, 'DISC-01', { module: 'Autentikasi', layers: ['UI'] });

  const response = await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
  expect(response, 'navigation response').not.toBeNull();
  const status = response!.status();

  const structure = await page.evaluate(() => {
    const labelFor = (el: Element): string | null => {
      const id = el.getAttribute('id');
      if (id) {
        const l = document.querySelector(`label[for="${CSS.escape(id)}"]`);
        if (l) return (l.textContent ?? '').trim();
      }
      const parentLabel = el.closest('label');
      return parentLabel ? (parentLabel.textContent ?? '').trim() : null;
    };
    const inputs = [...document.querySelectorAll('input, select, textarea')].map((el) => ({
      tag: el.tagName.toLowerCase(),
      type: el.getAttribute('type'),
      name: el.getAttribute('name'),
      id: el.getAttribute('id'),
      placeholder: el.getAttribute('placeholder'),
      ariaLabel: el.getAttribute('aria-label'),
      autocomplete: el.getAttribute('autocomplete'),
      required: (el as HTMLInputElement).required ?? false,
      label: labelFor(el),
      dataTestId: el.getAttribute('data-testid'),
    }));
    const buttons = [...document.querySelectorAll('button, [role="button"], input[type="submit"]')].map((el) => ({
      text: (el.textContent ?? (el as HTMLInputElement).value ?? '').trim().slice(0, 80),
      type: el.getAttribute('type'),
      ariaLabel: el.getAttribute('aria-label'),
      dataTestId: el.getAttribute('data-testid'),
    }));
    const forms = [...document.querySelectorAll('form')].map((f) => ({ action: f.getAttribute('action'), method: f.getAttribute('method') }));
    const links = [...document.querySelectorAll('a[href]')].map((a) => ({ text: (a.textContent ?? '').trim().slice(0, 60), href: a.getAttribute('href') }));
    const headings = [...document.querySelectorAll('h1, h2, h3')].map((h) => (h.textContent ?? '').trim().slice(0, 100));
    return { title: document.title, htmlLang: document.documentElement.lang, inputs, buttons, forms, links, headings };
  });

  await captureEvidence(page, info, 'DISC-01-login-page');

  const discovery = {
    url: redactUrl(page.url()),
    httpStatus: status,
    ...structure,
    guardSummary: guard.summary(),
    requestsSeenByGuard: guard.events.map((e) => ({ action: e.action, category: e.category, method: e.method, url: e.url, resourceType: e.resourceType })),
  };
  await info.attach(ATT.discovery, { body: JSON.stringify(discovery, null, 2), contentType: 'application/json' });

  expect(status, 'login page HTTP status').toBeLessThan(400);
  declareStatus(info, 'PASSED', `Login page reachable (HTTP ${status}); structure recorded. Application behaviour NOT validated.`);
});
