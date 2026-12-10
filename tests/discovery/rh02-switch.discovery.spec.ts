import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { openV2Session, settle, type V2Session } from '../../src/fixtures/v2-session';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getConfig } from '../../src/config/env';
import { ATT } from '../../src/reporting/annotations';

/**
 * DISC-RH02-SWITCH: what selecting a shipper in the header "Bertindak untuk" select does (user approved
 * 2026-11-19, guard still blocks non-GET so we only OBSERVE what would be sent). Afterwards the select is
 * set back to the placeholder. Output: request methods/paths, guard actions, storage keys, list summaries.
 */
test('DISC-RH02-SWITCH admin act-as selection', async ({ browser }, info) => {
  tagTest(info, 'DISC-RH02-SWITCH', { module: 'Header / Bertindak untuk', layers: ['UI', 'API'], roles: ['platform_admin'] });
  test.setTimeout(300_000);
  if (getConfig().guard.unverifiedGet !== 'log') block(info, 'GUARD_UNVERIFIED_GET=log not configured');
  const r = await openV2Session(browser, 'platform_admin');
  if ('error' in r) block(info, r.error);
  const s = r as V2Session;
  const api = new URL(getConfig().apiBaseUrl).origin;
  const reqHeaders: string[] = [];
  s.page.on('request', (q) => {
    if (q.url().startsWith(api)) {
      const h = Object.keys(q.headers()).filter((k) => /org|shipper|act|tenant/i.test(k));
      if (h.length) reqHeaders.push(`${q.method()} ${new URL(q.url()).pathname} headers=${h.join(',')}`);
    }
  });
  const since = (from: number) => [...new Set(s.guard.events.slice(from).filter((e) => e.url.startsWith(api)).map((e) => `${e.method} ${new URL(e.url).pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '<id>')}${new URL(e.url).search ? '?' + [...new URL(e.url).searchParams.keys()].join('&') : ''} ${e.action}`))];
  const summary = () =>
    s.page.evaluate(() => ({
      path: location.pathname,
      rows: document.querySelectorAll('table tbody tr').length,
      totalText: (document.body.innerText.match(/(Menampilkan|Total|dari)\s[^\n]{0,40}/) ?? [''])[0].replace(/\d/g, '#'),
      firstRowLen: (document.querySelector('table tbody tr')?.textContent ?? '').length,
      firstRowHash: [...(document.querySelector('table tbody tr')?.textContent ?? '')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7),
      storageKeys: [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter((k) => /org|shipper|act/i.test(k)),
      select: (() => { const el = document.querySelector('header select') as HTMLSelectElement | null; return el ? { idx: el.selectedIndex, n: el.options.length } : null; })(),
    }));
  try {
    if (!s.loginOk) block(info, `login not established (${s.landingPath})`);
    const out: Record<string, unknown> = {};
    await s.page.goto('/order', { waitUntil: 'domcontentloaded' });
    await settle(s.page, 3000);
    out.before = await summary();
    let from = s.guard.events.length;
    await s.page.locator('header select').first().selectOption({ index: 1 });
    await s.page.waitForTimeout(1500);
    await settle(s.page, 3000);
    out.afterSelect = await summary();
    out.requestsOnSelect = since(from);
    from = s.guard.events.length;
    await s.page.reload({ waitUntil: 'domcontentloaded' });
    await settle(s.page, 3000);
    out.afterReload = await summary();
    out.requestsOnReload = since(from);
    from = s.guard.events.length;
    await s.page.locator('header select').first().selectOption({ index: 0 }).catch(() => undefined);
    await settle(s.page, 3000);
    out.afterReset = await summary();
    out.requestsOnReset = since(from);
    out.orgHeaders = [...new Set(reqHeaders)].slice(0, 20);
    const body = JSON.stringify(out, null, 2);
    fs.writeFileSync(path.resolve(__dirname, '..', '..', 'data', 'extracts', 'discovery-rh02-switch.json'), body);
    await info.attach(ATT.discovery, { body, contentType: 'application/json' });
    declareStatus(info, 'PASSED', 'recorded');
  } finally {
    await s.close();
  }
});
