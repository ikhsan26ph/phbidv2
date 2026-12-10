import { test, expect } from '@playwright/test';
import { BrowserReadOnlyGuard } from '../../src/safety/browser-guard';
import { matchVerifiedEndpoint, type VerifiedEndpoint } from '../../src/api/endpoint-allowlist';
import { startSyntheticServer, type SyntheticServer } from './helpers/synthetic-server';

/**
 * Integration test of the browser guard against a LOCAL synthetic server.
 * The page deliberately attempts mutating requests (this file is the only place where
 * such calls are written, and they target 127.0.0.1 only). Assertion: the server never
 * receives them.
 */

const VERIFIED: VerifiedEndpoint[] = [
  { id: 'orders.list', method: 'GET', path: '/orders', sideEffectReview: { reviewed: true, evidence: 'synthetic', reviewedBy: 'unit-test', reviewedAt: '2026-11-16' } },
];

let srv: SyntheticServer;
test.beforeEach(async () => {
  srv = await startSyntheticServer();
});
test.afterEach(async () => {
  await srv.close();
});

function makeGuard(authExceptions: Array<{ method: string; url: string }> = []) {
  const api = `${srv.url}/api`;
  return new BrowserReadOnlyGuard({
    frontendBaseUrl: srv.url,
    apiBaseUrl: api,
    unverifiedGet: 'block',
    isVerifiedApiGet: (m, u) => Boolean(matchVerifiedEndpoint(m, u, api, VERIFIED)),
    authExceptions,
  });
}

test('mutating browser requests never reach the server', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const guard = makeGuard();
  await guard.install(context);
  const page = await context.newPage();
  await page.goto(srv.url + '/');

  const outcomes = await page.evaluate(async () => {
    const r: Record<string, string> = {};
    const attempt = async (name: string, fn: () => Promise<unknown>) => {
      try {
        await fn();
        r[name] = 'sent';
      } catch {
        r[name] = 'failed';
      }
    };
    await attempt('fetch-post', () => fetch('/api/orders', { method: 'POST', body: '{}' }));
    await attempt('fetch-put', () => fetch('/api/orders/1', { method: 'PUT', body: '{}' }));
    await attempt('fetch-patch', () => fetch('/api/orders/1', { method: 'PATCH', body: '{}' }));
    await attempt('fetch-delete', () => fetch('/api/orders/1', { method: 'DELETE' }));
    await attempt('fetch-get-unverified', () => fetch('/api/system/status'));
    await attempt('fetch-get-risky', () => fetch('/api/auth/logout'));
    await attempt('fetch-get-verified', () => fetch('/api/orders'));
    await attempt(
      'xhr-post',
      () =>
        new Promise((res, rej) => {
          const x = new XMLHttpRequest();
          x.open('POST', '/api/xhr');
          x.onload = res;
          x.onerror = rej;
          x.send('a=1');
        }),
    );
    r.beacon = String(navigator.sendBeacon('/api/beacon', 'x'));
    await new Promise((res) => {
      const ws = new WebSocket(location.origin.replace('http', 'ws') + '/socket');
      ws.onerror = res;
      ws.onclose = res;
      setTimeout(res, 1500);
    });
    return r;
  });

  // Native form POST navigation
  await page.evaluate(() => (document.getElementById('f') as HTMLFormElement).submit()).catch(() => undefined);
  await page.waitForTimeout(500);
  await context.close();

  const mutations = srv.received.filter((x) => x.method !== 'GET' && x.method !== 'HEAD' && x.method !== 'OPTIONS');
  expect(mutations, 'no mutating request reached the server').toEqual([]);
  expect(srv.received.map((x) => x.path)).not.toContain('/api/system/status');
  expect(srv.received.map((x) => x.path)).not.toContain('/api/auth/logout');
  expect(srv.received.map((x) => x.path)).toContain('/api/orders'); // verified GET passes
  expect(srv.upgrades, 'websocket blocked').toEqual([]);

  expect(outcomes['fetch-post']).toBe('failed');
  expect(outcomes['fetch-get-verified']).toBe('sent');

  const cats = guard.blocked().map((e) => e.category);
  expect(cats).toContain('non-read-only-method');
  expect(cats).toContain('unverified-api-get');
  expect(cats).toContain('risky-get-path');
  expect(guard.blockedMutations().length).toBeGreaterThanOrEqual(6);
});

test('approved auth exception lets exactly one configured POST through', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const guard = makeGuard([{ method: 'POST', url: `${srv.url}/api/auth/login` }]);
  await guard.install(context);
  const page = await context.newPage();
  await page.goto(srv.url + '/');
  await page.evaluate(async () => {
    await fetch('/api/auth/login', { method: 'POST', body: '{}' }).catch(() => undefined);
    await fetch('/api/auth/register', { method: 'POST', body: '{}' }).catch(() => undefined);
    await fetch('/api/orders', { method: 'POST', body: '{}' }).catch(() => undefined);
  });
  await context.close();
  const posts = srv.received.filter((x) => x.method === 'POST').map((x) => x.path);
  expect(posts).toEqual(['/api/auth/login']);
});

test('guard log redacts query values', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const guard = makeGuard();
  await guard.install(context);
  const page = await context.newPage();
  await page.goto(srv.url + '/');
  await page.evaluate(() => fetch('/api/x?token=abc123secret', { method: 'POST' }).catch(() => undefined));
  await context.close();
  const urls = guard.events.map((e) => e.url).join(' ');
  expect(urls).not.toContain('abc123secret');
});
