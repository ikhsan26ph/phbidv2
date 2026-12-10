import { test, expect } from '@playwright/test';
import { ReadOnlyApiClient, ReadOnlyViolationError } from '../../src/api/readonly-api-client';
import type { VerifiedEndpoint } from '../../src/api/endpoint-allowlist';
import { startSyntheticServer, type SyntheticServer } from './helpers/synthetic-server';

const review = { reviewed: true, evidence: 'synthetic fixture', reviewedBy: 'unit-test', reviewedAt: '2026-11-16' };
const ENDPOINTS: VerifiedEndpoint[] = [
  { id: 'orders.list', method: 'GET', path: '/orders', allowedQueryParams: ['page'], sideEffectReview: review },
  { id: 'orders.get', method: 'GET', path: '/orders/:id', sideEffectReview: review },
  { id: 'ping', method: 'HEAD', path: '/ping', sideEffectReview: review },
  { id: 'redirecting', method: 'GET', path: '/redirect', sideEffectReview: review },
  { id: 'unreviewed', method: 'GET', path: '/invoices', sideEffectReview: { reviewed: false, evidence: '', reviewedBy: '', reviewedAt: '' } },
];

let srv: SyntheticServer;
let client: ReadOnlyApiClient;
test.beforeEach(async () => {
  srv = await startSyntheticServer();
  client = await ReadOnlyApiClient.create({ baseUrl: `${srv.url}/api`, endpoints: ENDPOINTS });
});
test.afterEach(async () => {
  await client.dispose();
  await srv.close();
});

test('exposes no mutating methods', () => {
  const c = client as unknown as Record<string, unknown>;
  for (const m of ['post', 'put', 'patch', 'delete', 'fetch']) expect(c[m]).toBeUndefined();
});

test('verified GET works and is a GET on the wire; response headers are redacted', async () => {
  const r = await client.get('orders.list', {}, { page: 2 });
  expect(r.status).toBe(200);
  expect(srv.received).toEqual([{ method: 'GET', path: '/api/orders?page=2' }]);
  expect(JSON.stringify(r.headers)).not.toContain('supersecretcookievalue');
});

test('path params are encoded', async () => {
  await client.get('orders.get', { id: 'A 1' });
  expect(srv.received[0].path).toBe('/api/orders/A%201');
});

test('unknown / unreviewed endpoints are refused before any network call', async () => {
  await expect(client.get('orders.create')).rejects.toThrow(ReadOnlyViolationError);
  await expect(client.get('unreviewed')).rejects.toThrow(ReadOnlyViolationError);
  expect(srv.received).toEqual([]);
});

test('undeclared query param and path traversal are refused', async () => {
  await expect(client.get('orders.list', {}, { export: 'all' })).rejects.toThrow(/not allowed/);
  await expect(client.get('orders.get', { id: '../admin' })).rejects.toThrow(/illegal/);
  await expect(client.get('orders.get', { id: 'a/b' })).rejects.toThrow(/illegal/);
  await expect(client.get('orders.get', {})).rejects.toThrow(/missing path param/);
  expect(srv.received).toEqual([]);
});

test('HEAD-only endpoint cannot be fetched with GET', async () => {
  await expect(client.get('ping')).rejects.toThrow(/only allows HEAD/);
  const r = await client.head('ping');
  expect(r.status).toBe(200);
  expect(srv.received).toEqual([{ method: 'HEAD', path: '/api/ping' }]);
});

test('redirects are not followed', async () => {
  const r = await client.get('redirecting');
  expect(r.status).toBe(302);
  expect(srv.received.map((x) => x.path)).not.toContain('/api/danger-after-redirect');
});

test('allowlist containing a non-GET/HEAD entry is rejected at construction', async () => {
  const bad = [{ ...ENDPOINTS[0], id: 'bad', method: 'POST' as unknown as 'GET' }];
  await expect(ReadOnlyApiClient.create({ baseUrl: `${srv.url}/api`, endpoints: bad })).rejects.toThrow(/only GET\/HEAD/);
});
