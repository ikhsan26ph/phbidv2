import { test, expect } from '@playwright/test';
import { decide, decideWebSocket, type GuardPolicyOptions } from '../../src/safety/readonly-policy';
import { matchVerifiedEndpoint, type VerifiedEndpoint } from '../../src/api/endpoint-allowlist';
import { parseAuthExceptions } from '../../src/config/env';

// Synthetic hosts only — no real target is contacted by this file.
const FRONT = 'http://front.test:3000';
const API = 'http://api.test:3001/api';

const VERIFIED: VerifiedEndpoint[] = [
  { id: 'orders.list', method: 'GET', path: '/orders', allowedQueryParams: ['page'], sideEffectReview: { reviewed: true, evidence: 'synthetic', reviewedBy: 'unit-test', reviewedAt: '2026-11-16' } },
  { id: 'orders.get', method: 'GET', path: '/orders/:id', sideEffectReview: { reviewed: true, evidence: 'synthetic', reviewedBy: 'unit-test', reviewedAt: '2026-11-16' } },
  { id: 'unreviewed', method: 'GET', path: '/invoices', sideEffectReview: { reviewed: false, evidence: '', reviewedBy: '', reviewedAt: '' } },
];

function opts(over: Partial<GuardPolicyOptions> = {}): GuardPolicyOptions {
  return {
    frontendBaseUrl: FRONT,
    apiBaseUrl: API,
    unverifiedGet: 'block',
    isVerifiedApiGet: (m, u) => Boolean(matchVerifiedEndpoint(m, u, API, VERIFIED)),
    ...over,
  };
}

test.describe('Read-only policy: method rules (deny by default)', () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'TRACE', 'CONNECT', 'PROPFIND', 'post']) {
    test(`blocks ${method} to API`, () => {
      expect(decide({ method, url: `${API}/orders` }, opts())).toMatchObject({ action: 'block', category: 'non-read-only-method' });
    });
    test(`blocks ${method} to frontend (e.g. Next.js server action)`, () => {
      expect(decide({ method, url: `${FRONT}/orders/new` }, opts()).action).toBe('block');
    });
  }

  test('allows CORS preflight OPTIONS', () => {
    expect(decide({ method: 'OPTIONS', url: `${API}/orders` }, opts()).action).toBe('allow');
  });
});

test.describe('Read-only policy: GET is not automatically safe', () => {
  test('frontend page/asset GET allowed', () => {
    expect(decide({ method: 'GET', url: `${FRONT}/login` }, opts()).category).toBe('frontend-page-or-asset');
    expect(decide({ method: 'GET', url: `${FRONT}/_next/static/chunks/main.js` }, opts()).action).toBe('allow');
  });

  test('verified API GET allowed', () => {
    expect(decide({ method: 'GET', url: `${API}/orders?page=2` }, opts()).category).toBe('verified-api-get');
    expect(decide({ method: 'GET', url: `${API}/orders/123` }, opts()).category).toBe('verified-api-get');
    expect(decide({ method: 'HEAD', url: `${API}/orders/123` }, opts()).category).toBe('verified-api-get');
  });

  test('unverified API GET blocked by default', () => {
    expect(decide({ method: 'GET', url: `${API}/system/status` }, opts())).toMatchObject({ action: 'block', category: 'unverified-api-get' });
  });

  test('unreviewed allowlist entry is not honoured', () => {
    expect(decide({ method: 'GET', url: `${API}/invoices` }, opts()).action).toBe('block');
  });

  test('undeclared query parameter makes a verified endpoint unverified', () => {
    expect(decide({ method: 'GET', url: `${API}/orders?page=1&export=all` }, opts()).action).toBe('block');
  });

  test('GET to other path on API origin (outside base path) is still API and blocked', () => {
    expect(decide({ method: 'GET', url: 'http://api.test:3001/admin/things' }, opts()).action).toBe('block');
  });

  test('Next.js /api route on frontend origin treated as API', () => {
    expect(decide({ method: 'GET', url: `${FRONT}/api/whatever` }, opts())).toMatchObject({ action: 'block', category: 'unverified-api-get' });
  });

  test('log mode allows unverified API GET but labels it', () => {
    expect(decide({ method: 'GET', url: `${API}/system/status` }, opts({ unverifiedGet: 'log' }))).toMatchObject({ action: 'allow', category: 'unverified-api-get-logged' });
  });

  for (const p of ['/auth/logout', '/notifications/mark-read', '/notifications/read-all', '/invoice/1/generate', '/users/1/delete', '/reminder/send', '/sync', '/feature/toggle', '/x/approve', '/order/hapus/12', '/order/batal', '/user/keluar', '/invoice/setujui', '/notif/kirim']) {
    test(`risky GET path blocked even in log mode: ${p}`, () => {
      expect(decide({ method: 'GET', url: `${API}${p}` }, opts({ unverifiedGet: 'log' }))).toMatchObject({ action: 'block', category: 'risky-get-path' });
    });
  }

  test('Indonesian words only match whole path segments (no false positive on pengiriman)', () => {
    expect(decide({ method: 'GET', url: `${FRONT}/progres-pengiriman` }, opts()).action).toBe('allow');
  });

  test('static asset names do not trigger the risky-path rule, but real routes still do', () => {
    expect(decide({ method: 'GET', url: `${FRONT}/assets/js/toggle-switch.js` }, opts()).action).toBe('allow');
    expect(decide({ method: 'GET', url: `${FRONT}/assets/css/hapus.css` }, opts()).action).toBe('allow');
    expect(decide({ method: 'GET', url: `${FRONT}/user/toggle` }, opts()).action).toBe('block');
  });

  test('risky GET path blocked on frontend origin too', () => {
    expect(decide({ method: 'GET', url: `${FRONT}/logout` }, opts()).action).toBe('block');
  });

  test('third-party origin blocked; extra allowed origin permitted (GET only)', () => {
    expect(decide({ method: 'GET', url: 'https://cdn.example.com/x.js' }, opts()).category).toBe('third-party-origin');
    const o = opts({ extraAllowedOrigins: ['https://cdn.example.com'] });
    expect(decide({ method: 'GET', url: 'https://cdn.example.com/x.js' }, o).action).toBe('allow');
    expect(decide({ method: 'POST', url: 'https://cdn.example.com/x' }, o).action).toBe('block');
  });

  test('data:/blob: allowed, other schemes blocked, junk URL blocked', () => {
    expect(decide({ method: 'GET', url: 'data:image/png;base64,AAAA' }, opts()).action).toBe('allow');
    expect(decide({ method: 'GET', url: 'ftp://x/y' }, opts()).action).toBe('block');
    expect(decide({ method: 'GET', url: 'not a url' }, opts()).action).toBe('block');
  });
});

test.describe('Read-only policy: auth exception', () => {
  const ex = [{ method: 'POST', url: `${API}/auth/login` }];

  test('no exception -> login POST blocked', () => {
    expect(decide({ method: 'POST', url: `${API}/auth/login` }, opts()).action).toBe('block');
  });

  test('exception allows only the exact method + URL', () => {
    const o = opts({ authExceptions: ex });
    expect(decide({ method: 'POST', url: `${API}/auth/login` }, o).category).toBe('approved-auth-exception');
    expect(decide({ method: 'POST', url: `${API}/auth/login?x=1` }, o).action).toBe('allow');
    expect(decide({ method: 'PUT', url: `${API}/auth/login` }, o).action).toBe('block');
    expect(decide({ method: 'POST', url: `${API}/auth/login2` }, o).action).toBe('block');
    expect(decide({ method: 'POST', url: `${API}/auth/register` }, o).action).toBe('block');
    expect(decide({ method: 'POST', url: `${API}/orders` }, o).action).toBe('block');
  });

  test('parseAuthExceptions accepts only well-formed POST/PUT/PATCH entries', () => {
    expect(parseAuthExceptions('')).toEqual([]);
    expect(parseAuthExceptions('POST http://a.test/api/auth/login, post http://a.test/api/auth/refresh')).toEqual([
      { method: 'POST', url: 'http://a.test/api/auth/login' },
      { method: 'POST', url: 'http://a.test/api/auth/refresh' },
    ]);
    expect(parseAuthExceptions('DELETE http://a.test/x, POST notaurl, POST http://a.test/x extra, GET http://a.test/y')).toEqual([]);
  });
});

test.describe('Read-only policy: WebSocket', () => {
  test('only Next.js HMR socket on frontend host allowed', () => {
    expect(decideWebSocket('ws://front.test:3000/_next/webpack-hmr?id=1', FRONT).action).toBe('allow');
    expect(decideWebSocket('ws://api.test:3001/socket.io/?EIO=4', FRONT).action).toBe('block');
    expect(decideWebSocket('ws://front.test:3000/ws', FRONT).action).toBe('block');
  });
});

test.describe('Read-only policy: master import template download (user approval 2026-12-02)', () => {
  const STG = 'https://apiphbid-staging.example.com/api';
  const o = (over: Partial<GuardPolicyOptions> = {}) => opts({ apiBaseUrl: STG, ...over });
  test('allowed only in a staging write session, exact path', () => {
    expect(decide({ method: 'GET', url: `${STG}/master-import/kemasan/template` }, o({ allowApiWrites: true }))).toMatchObject({ action: 'allow', category: 'approved-template-download' });
  });
  test('still blocked in read-only sessions', () => {
    expect(decide({ method: 'GET', url: `${STG}/master-import/kemasan/template` }, o())).toMatchObject({ action: 'block', category: 'risky-get-path' });
  });
  test('still blocked on a non-staging API host', () => {
    expect(decide({ method: 'GET', url: `${API}/master-import/kemasan/template` }, opts({ allowApiWrites: true }))).toMatchObject({ action: 'block', category: 'risky-get-path' });
  });
  test('other import paths stay blocked for GET', () => {
    for (const p of ['/master-import/kemasan/parse', '/master-import/kemasan/template/extra', '/import/kemasan/template', '/master-import/kemasan/commit']) {
      expect(decide({ method: 'GET', url: `${STG}${p}` }, o({ allowApiWrites: true }))).toMatchObject({ action: 'block', category: 'risky-get-path' });
    }
  });
});
