import type { Browser, BrowserContext, Page } from '@playwright/test';
import { BrowserReadOnlyGuard } from '../safety/browser-guard';
import { getConfig, getRoleCredentials, type RoleKey } from '../config/env';
import { guardOptionsFrom } from './test';
import { LoginPage } from '../pages/LoginPage';

export interface V2Session {
  context: BrowserContext;
  page: Page;
  guard: BrowserReadOnlyGuard;
  role: RoleKey;
  loginOk: boolean;
  landingPath: string;
  loginStatus?: number;
  /** Organisation name read from the app's own GET auth/me or me/organization response (for guide §5 "Akun dan organisasi"). */
  organization: () => string | undefined;
  /** Authorization header seen on the app's own API calls (kept in memory only; never stored or logged). */
  authHeader: () => string | undefined;
  /** API responses with status >= 400 seen on the API origin (method, path, status), in order. */
  failures: Array<{ at: number; method: string; path: string; status: number }>;
  /** Non-GET API requests with their response (writes; only possible in a write session). Bodies kept in memory for evidence. */
  writes: Array<{ at: number; method: string; path: string; status?: number; body?: string; response?: string }>;
  writable: boolean;
  /** Failures observed from the successful login until the landing page settled (RH-01 criterion). */
  landingFailures: Array<{ method: string; path: string; status: number }>;
  close: () => Promise<void>;
}

/**
 * Opens a guarded browser context for a V2 role and logs in through the real login form
 * (approved: POST auth/login + auth/refresh via AUTH_POST_EXCEPTIONS). One login per call.
 * Saved V2 sessions go stale (refresh token appears single-use), so scenarios use a fresh login.
 * Returns loginOk=false (never throws) so callers can report BLOCKED with the cause.
 */
export async function openV2Session(browser: Browser, role: RoleKey, opts: { writes?: boolean } = {}): Promise<V2Session | { error: string }> {
  const cfg = getConfig();
  const creds = getRoleCredentials(role);
  if (!creds) return { error: `credentials for ${role} not configured` };
  if (!cfg.guard.authPostApproved || cfg.guard.authExceptions.length === 0) return { error: 'auth POST exceptions not approved/configured' };
  if (opts.writes && !cfg.guard.stagingWriteApproved) return { error: 'STAGING_WRITE_APPROVED is not set; mutation scenario cannot write' };
  const guard = new BrowserReadOnlyGuard({ ...guardOptionsFrom(cfg), allowApiWrites: Boolean(opts.writes) });
  const context = await browser.newContext({ serviceWorkers: 'block', baseURL: cfg.frontendBaseUrl, locale: 'id-ID', timezoneId: 'Asia/Jakarta' });
  await guard.install(context);
  const page = await context.newPage();
  let auth: string | undefined;
  let loginStatus: number | undefined;
  let org: string | undefined;
  let sinceLoginIdx = 0;
  const failures: V2Session['failures'] = [];
  const writes: V2Session['writes'] = [];
  const apiOrigin = new URL(cfg.apiBaseUrl).origin;
  page.on('request', (r) => {
    if (new URL(r.url()).origin === apiOrigin) {
      const h = r.headers()['authorization'];
      if (h) auth = h;
      const m = r.method();
      if (m !== 'GET' && m !== 'HEAD' && m !== 'OPTIONS' && !/\/auth\/(login|refresh)$/.test(new URL(r.url()).pathname)) {
        writes.push({ at: Date.now(), method: m, path: new URL(r.url()).pathname, body: (r.postData() ?? '').slice(0, 4000) });
      }
    }
  });
  page.on('requestfinished', async (r) => {
    const w = writes.find((x) => x.status === undefined && x.method === r.method() && x.path === new URL(r.url()).pathname);
    if (!w) return;
    const resp = await r.response().catch(() => null);
    w.status = resp?.status();
    w.response = resp ? ((await resp.text().catch(() => '')) ?? '').slice(0, 4000) : undefined;
  });
  page.on('requestfailed', (r) => {
    const w = writes.find((x) => x.status === undefined && x.method === r.method() && x.path === new URL(r.url()).pathname);
    if (w) w.status = -1;
  });
  page.on('response', (r) => {
    const u = new URL(r.url());
    if (r.request().method() === 'POST' && u.pathname.endsWith('/auth/login')) {
      loginStatus = r.status();
      sinceLoginIdx = failures.length;
    } else if (u.origin === apiOrigin && r.status() >= 400) {
      failures.push({ at: Date.now(), method: r.request().method(), path: u.pathname, status: r.status() });
    } else if (u.origin === apiOrigin && r.request().method() === 'GET' && /\/(me\/organization|auth\/me)$/.test(u.pathname)) {
      r.json()
        .then((j) => {
          const name = pickOrganizationName(j, u.pathname.endsWith('/me/organization'));
          if (name && (!org || u.pathname.endsWith('/me/organization'))) org = name;
        })
        .catch(() => undefined);
    }
  });
  const login = new LoginPage(page);
  await login.goto();
  await login.fillCredentials(creds.username, creds.password);
  await login.submit();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 25_000 }).catch(() => undefined);
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(3000);
  const landingPath = new URL(page.url()).pathname;
  const landingFailures = failures.slice(sinceLoginIdx).map(({ method, path, status }) => ({ method, path, status }));
  return {
    failures,
    writes,
    writable: Boolean(opts.writes),
    landingFailures,
    context,
    page,
    guard,
    role,
    loginOk: !landingPath.startsWith('/login') && (loginStatus ?? 200) < 400,
    landingPath,
    loginStatus,
    authHeader: () => auth,
    organization: () => org,
    close: () => context.close(),
  };
}

/** Finds an organisation name in an auth/me or me/organization payload (shape not documented; best effort). */
export function pickOrganizationName(j: unknown, isOrgPayload = false, depth = 0): string | undefined {
  if (!j || typeof j !== 'object' || depth > 4) return undefined;
  const o = j as Record<string, unknown>;
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string' && v.trim() && /^(organi[sz]ation|organisasi|org|company|perusahaan)_?name$/i.test(k)) return v.trim();
  }
  for (const [k, v] of Object.entries(o)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && /^(organi[sz]ation|organisasi|org|company|perusahaan)$/i.test(k)) {
      const n = (v as Record<string, unknown>).name ?? (v as Record<string, unknown>).nama;
      if (typeof n === 'string' && n.trim()) return n.trim();
    }
  }
  // me/organization returns the organisation itself under data (never applied to auth/me: `name` there is the user)
  if (isOrgPayload && depth === 1 && typeof o.name === 'string' && o.name.trim() && ('id' in o)) return o.name.trim();
  for (const k of ['data', 'user', 'result']) {
    const n = pickOrganizationName(o[k], isOrgPayload, depth + 1);
    if (n) return n;
  }
  return undefined;
}

/** Waits until the app shell (menu) is rendered and no spinner is shown (dev server compiles pages on first visit). */
export async function settle(page: Page, extraMs = 1500): Promise<void> {
  await page.waitForFunction(() => document.querySelector('aside a[href], nav a[href]') && !document.querySelector('[class*="animate-spin"]'), undefined, { timeout: 40_000 }).catch(() => undefined);
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
  await page.waitForTimeout(extraMs);
}
