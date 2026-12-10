import fs from 'node:fs';
import path from 'node:path';
import { test } from '../../src/fixtures/test';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { ATT } from '../../src/reporting/annotations';

/**
 * DISC-API-SHAPE: records the STRUCTURE of V2 list endpoints (field names, pagination numbers,
 * query-parameter names, request header NAMES) as the pages call them. No response values are stored
 * except numeric pagination/total fields. Admin session; navigation only. Session is written back after use.
 */
const AUTH = path.resolve(__dirname, '..', '..', '.auth', 'platform_admin.json');
const PAGES = ['/order', '/lelang', '/negosiasi', '/penugasan-tracking', '/lelang-kontrak', '/cari-penawaran', '/dashboard-lelang'];
const NUMERIC_KEY = /total|count|page|limit|last|per|size|skip|offset/i;

function shape(v: unknown, depth = 0): unknown {
  if (Array.isArray(v)) return { _array: v.length, item: v.length ? shape(v[0], depth + 1) : null };
  if (v && typeof v === 'object') {
    if (depth > 3) return '{…}';
    const o: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (typeof val === 'number' && NUMERIC_KEY.test(k)) o[k] = val;
      else o[k] = shape(val, depth + 1);
    }
    return o;
  }
  return v === null ? 'null' : typeof v;
}

test.describe('api shape', () => {
  let ok = false;
  test.afterEach(async ({ context }) => {
    if (!ok) return;
    await context.storageState({ path: AUTH });
    fs.chmodSync(AUTH, 0o600);
  });
  test.use({ storageState: fs.existsSync(AUTH) ? AUTH : undefined });

  test('DISC-API-SHAPE admin list endpoints', async ({ page, appConfig }, info) => {
    tagTest(info, 'DISC-API-SHAPE', { module: 'API', layers: ['API'], roles: ['platform_admin'] });
    test.setTimeout(400_000);
    if (!fs.existsSync(AUTH)) block(info, 'no admin session');
    if (appConfig.guard.unverifiedGet !== 'log') block(info, 'GUARD_UNVERIFIED_GET=log not configured');

    const apiOrigin = new URL(appConfig.apiBaseUrl).origin;
    const found: Record<string, unknown> = {};
    page.on('response', async (r) => {
      const u = new URL(r.url());
      if (u.origin !== apiOrigin || r.request().method() !== 'GET') return;
      if (!/\/api\/(orders?|lelang|lelang-kontrak|lelang\/negosiasi|penugasan-tracking|dashboard-lelang)(\/|$)/.test(u.pathname) || /options|live|vendor/.test(u.pathname)) return;
      const key = u.pathname;
      if (found[key]) return;
      const body = await r.json().catch(() => undefined);
      found[key] = {
        status: r.status(),
        queryKeys: [...u.searchParams.keys()],
        requestHeaderNames: Object.keys(r.request().headers()).filter((h) => !/^(sec-|accept|user-agent|referer|origin|host|connection)/i.test(h)),
        shape: shape(body),
      };
    });

    for (const p of PAGES) {
      await page.goto(p, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => document.querySelector('aside a[href], nav a[href]') && !document.querySelector('[class*="animate-spin"]'), undefined, { timeout: 40_000 }).catch(() => undefined);
      await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
      await page.waitForTimeout(1500);
      ok = !page.url().includes('/login');
    }
    await info.attach(ATT.discovery, { body: JSON.stringify(found, null, 2), contentType: 'application/json' });
    declareStatus(info, 'PASSED', `Recorded structure of ${Object.keys(found).length} endpoint(s). No values stored.`);
  });
});
