import net from 'node:net';
import { test, expect } from '../../src/fixtures/test';
import { block, declareStatus, tagTest } from '../../src/fixtures/status';
import { getDbConfig } from '../../src/config/env';
import { ATT } from '../../src/reporting/annotations';

/**
 * Non-mutating reachability probes.
 *  - Only the configured BASE URLs are requested, with GET and redirect: 'manual'.
 *  - No credentials, cookies or business endpoints.
 *  - DB: TCP connect only (no authentication attempt).
 * Unreachable -> BLOCKED (not FAILED).
 */

async function probeHttp(url: string): Promise<{ ok: boolean; status?: number; location?: string; server?: string; poweredBy?: string; error?: string; ms: number }> {
  const t0 = Date.now();
  try {
    const res = await fetch(url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(15_000) });
    await res.body?.cancel();
    return {
      ok: true,
      status: res.status,
      location: res.headers.get('location') ?? undefined,
      server: res.headers.get('server') ?? undefined,
      poweredBy: res.headers.get('x-powered-by') ?? undefined,
      ms: Date.now() - t0,
    };
  } catch (e) {
    return { ok: false, error: String((e as Error).cause ?? e), ms: Date.now() - t0 };
  }
}

function probeTcp(host: string, port: number, timeoutMs = 5000): Promise<{ open: boolean; error?: string }> {
  return new Promise((resolve) => {
    const s = net.connect({ host, port });
    const done = (r: { open: boolean; error?: string }) => {
      s.destroy();
      resolve(r);
    };
    s.setTimeout(timeoutMs, () => done({ open: false, error: 'timeout' }));
    s.once('connect', () => done({ open: true }));
    s.once('error', (e) => done({ open: false, error: e.message }));
  });
}

test.describe('Connectivity (non-mutating)', () => {
  const targets = (cfg: ReturnType<typeof import('../../src/config/env').getConfig>) => [
    { id: 'CONN-01', name: 'PHBID V2 frontend /login', url: new URL('/login', cfg.frontendBaseUrl).toString() },
    { id: 'CONN-02', name: 'PHBID V2 API base URL', url: cfg.apiBaseUrl },
    { id: 'CONN-03', name: 'Legacy Laut base URL', url: cfg.legacyLautUrl },
    { id: 'CONN-04', name: 'Legacy Darat base URL', url: cfg.legacyDaratUrl },
  ];

  for (const idx of [0, 1, 2, 3]) {
    test(`CONN-0${idx + 1} reachability`, async ({ appConfig }, info) => {
      const t = targets(appConfig)[idx];
      tagTest(info, t.id, { module: 'Connectivity', layers: ['API'] });
      const r = await probeHttp(t.url);
      await info.attach(ATT.connectivity, { body: JSON.stringify({ target: t.name, url: t.url, ...r }, null, 2), contentType: 'application/json' });
      if (!r.ok) block(info, `${t.name} unreachable: ${r.error}`);
      // Reachability only: any HTTP response proves the host answers. Status is recorded, not judged.
      expect(r.status).toBeGreaterThan(0);
      declareStatus(info, 'PASSED', `${t.name} reachable: HTTP ${r.status}${r.location ? ` -> ${r.location}` : ''} (${r.ms} ms)`);
    });
  }

  test('CONN-05 database TCP reachability (no authentication)', async ({ appConfig }, info) => {
    tagTest(info, 'CONN-05', { module: 'Connectivity', layers: ['DB'] });
    const db = getDbConfig();
    const host = db?.host ?? new URL(appConfig.frontendBaseUrl).hostname;
    const port = db?.port ?? 5432;
    const r = await probeTcp(host, port);
    await info.attach(ATT.connectivity, {
      body: JSON.stringify({ target: 'postgres tcp', host, port, hostSource: db ? 'DB_HOST' : 'frontend host (DB_HOST not configured)', ...r }, null, 2),
      contentType: 'application/json',
    });
    if (!r.open) block(info, `TCP ${host}:${port} not reachable: ${r.error}`);
    declareStatus(
      info,
      'PASSED',
      `TCP ${host}:${port} open. NOT verified: that it is PostgreSQL / phbid_v2_rehearsal_dryrun, or that a SELECT-only account exists.`,
    );
  });
});
