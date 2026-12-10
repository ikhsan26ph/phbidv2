import fs from 'node:fs';
import path from 'node:path';
import { test } from '../../src/fixtures/test';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { ATT } from '../../src/reporting/annotations';
import type { RoleKey } from '../../src/config/env';

/**
 * DISC-FU-<role>: follow-up discovery (2026-11-17). Navigation only, no clicks.
 *  - /users vs /pengaturan-akun (guide scenario 23 names "/users")
 *  - origins of blocked third-party GETs (map tiles, /uploads)  [admin only]
 *  - number/shape of organisations returned by GET /api/auth/organizations (in memory; names kept only in the git-ignored attachment)
 * Session is written back after use (refresh token appears single-use).
 */
const ROLES: RoleKey[] = ['platform_admin', 'shipper_a', 'transporter'];
const AUTH_DIR = path.resolve(__dirname, '..', '..', '.auth');

for (const role of ROLES) {
  test.describe(`followup ${role}`, () => {
    let ok = false;
    test.afterEach(async ({ context }) => {
      if (!ok) return;
      const f = path.join(AUTH_DIR, `${role}.json`);
      await context.storageState({ path: f });
      fs.chmodSync(f, 0o600);
    });
    test.use({ storageState: fs.existsSync(path.join(AUTH_DIR, `${role}.json`)) ? path.join(AUTH_DIR, `${role}.json`) : undefined });

    test(`DISC-FU-${role}`, async ({ page, guard, appConfig }, info) => {
      tagTest(info, `DISC-FU-${role}`, { module: 'Navigasi', layers: ['UI', 'API'], roles: [role] });
      test.setTimeout(300_000);
      if (!fs.existsSync(path.join(AUTH_DIR, `${role}.json`))) block(info, `no saved session for ${role}`);
      if (appConfig.guard.unverifiedGet !== 'log') block(info, 'GUARD_UNVERIFIED_GET=log not configured');

      let orgs: unknown;
      page.on('response', async (r) => {
        if (new URL(r.url()).pathname.endsWith('/auth/organizations') && r.request().method() === 'GET') orgs = await r.json().catch(() => undefined);
      });
      const settle = async () => {
        await page.waitForFunction(() => document.querySelector('aside a[href], nav a[href]') && !document.querySelector('[class*="animate-spin"]'), undefined, { timeout: 40_000 }).catch(() => undefined);
        await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
        await page.waitForTimeout(1500);
      };
      const visit = async (p: string) => {
        const resp = await page.goto(p, { waitUntil: 'domcontentloaded' });
        await settle();
        const u = new URL(page.url());
        const body = await page.evaluate(() => ({
          headings: [...document.querySelectorAll('h1,h2')].map((h) => (h.textContent ?? '').trim().slice(0, 80)).filter(Boolean).slice(0, 4),
          bodyText: (document.querySelector('main')?.textContent ?? document.body.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 160),
        }));
        return { requested: p, documentStatus: resp?.status() ?? null, finalPath: u.pathname, ...body };
      };

      const pages = [await visit('/')];
      ok = !pages[0].finalPath.startsWith('/login');
      for (const p of ['/users', '/pengaturan-akun']) pages.push(await visit(p));
      if (role === 'platform_admin') for (const p of ['/tracking-location', '/progres-pengiriman']) pages.push(await visit(p));

      const third = new Map<string, number>();
      for (const e of guard.events.filter((e) => e.category === 'third-party-origin')) {
        const o = new URL(e.url).origin;
        third.set(o, (third.get(o) ?? 0) + 1);
      }
      const arr = Array.isArray(orgs) ? orgs : Array.isArray((orgs as { data?: unknown })?.data) ? ((orgs as { data: unknown[] }).data) : undefined;
      await info.attach(ATT.discovery, {
        body: JSON.stringify({
          role,
          pages,
          thirdPartyOrigins: [...third.entries()].map(([origin, n]) => ({ origin, requests: n })),
          organizations: arr
            ? { count: arr.length, fields: [...new Set(arr.flatMap((o) => Object.keys(o as object)))].slice(0, 15), items: arr.slice(0, 10).map((o) => { const r = o as Record<string, unknown>; return { id: r.id, name: r.name ?? r.nama, type: r.type ?? r.tipe ?? r.jenis ?? r.role }; }) }
            : { raw: typeof orgs },
        }, null, 2),
        contentType: 'application/json',
      });
      declareStatus(info, 'PASSED', 'Follow-up discovery only; no behaviour validated.');
    });
  });
}
