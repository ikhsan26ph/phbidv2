import fs from 'node:fs';
import path from 'node:path';

/**
 * Environment-based configuration.
 *
 * Load order (first value wins, real process env always wins):
 *   1. process.env
 *   2. .env.<PHBID_ENV>
 *   3. .env
 *
 * Uses Node's built-in process.loadEnvFile (no dotenv dependency).
 */

const ROOT = path.resolve(__dirname, '..', '..');
let loaded = false;

export function loadEnvFiles(root: string = ROOT): string[] {
  if (loaded) return [];
  loaded = true;
  const envName = process.env.PHBID_ENV ?? 'rehearsal';
  const candidates = [path.join(root, `.env.${envName}`), path.join(root, '.env')];
  const used: string[] = [];
  for (const file of candidates) {
    if (fs.existsSync(file)) {
      // loadEnvFile does not overwrite keys that already exist in process.env
      process.loadEnvFile(file);
      used.push(path.basename(file));
    }
  }
  return used;
}

export type RoleKey = 'platform_admin' | 'shipper_a' | 'shipper_b' | 'transporter';

export const ROLE_ENV_PREFIX: Record<RoleKey, string> = {
  platform_admin: 'PHBID_PLATFORM_ADMIN',
  shipper_a: 'PHBID_SHIPPER_A',
  shipper_b: 'PHBID_SHIPPER_B',
  transporter: 'PHBID_TRANSPORTER',
};

export interface DbConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  ssl: boolean;
  statementTimeoutMs: number;
  requireSelectOnly: boolean;
}

export interface AppConfig {
  envName: string;
  frontendBaseUrl: string;
  apiBaseUrl: string;
  legacyLautUrl: string;
  legacyDaratUrl: string;
  guard: {
    unverifiedGet: 'block' | 'log';
    extraAllowedOrigins: string[];
    authPostApproved: boolean;
    /** Exact "METHOD URL" pairs (e.g. login + token refresh). Only honoured when authPostApproved. */
    authExceptions: Array<{ method: string; url: string }>;
    /** Reviewed read-only list queries sent as POST by LEGACY pages (e.g. /order/search_order_list). Needs readPostApproved. */
    readPostApproved: boolean;
    readPostExceptions: Array<{ method: string; url: string }>;
    /** User approval 2026-11-25: mutation scenarios may write, on staging only. Enforced again in the guard (host check). */
    stagingWriteApproved: boolean;
  };
  headless: boolean;
}

function str(name: string, fallback = ''): string {
  const v = process.env[name];
  return v === undefined || v.trim() === '' ? fallback : v.trim();
}

function bool(name: string, fallback: boolean): boolean {
  const v = str(name);
  if (!v) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
}

/** "POST http://h/api/auth/login, POST http://h/api/auth/refresh" -> [{method,url}] (invalid entries dropped). */
export function parseAuthExceptions(raw: string): Array<{ method: string; url: string }> {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const [method, url, ...rest] = entry.split(/\s+/);
      if (!method || !url || rest.length > 0 || !/^(POST|PUT|PATCH)$/i.test(method)) return undefined;
      try {
        new URL(url);
      } catch {
        return undefined;
      }
      return { method: method.toUpperCase(), url };
    })
    .filter((x): x is { method: string; url: string } => Boolean(x));
}

export function getConfig(): AppConfig {
  loadEnvFiles();
  const unverified = str('GUARD_UNVERIFIED_GET', 'block').toLowerCase();
  return {
    envName: str('PHBID_ENV', 'rehearsal'),
    frontendBaseUrl: str('FRONTEND_BASE_URL', 'http://192.168.0.233:3000'),
    apiBaseUrl: str('API_BASE_URL', 'http://192.168.0.233:3001/api'),
    legacyLautUrl: str('LEGACY_LAUT_URL', 'https://phbidlautdemo.prahu-hub.com/'),
    legacyDaratUrl: str('LEGACY_DARAT_URL', 'https://phbiddaratdemo.prahu-hub.com/'),
    guard: {
      // anything other than an explicit "log" is treated as "block" (fail safe)
      unverifiedGet: unverified === 'log' ? 'log' : 'block',
      extraAllowedOrigins: str('GUARD_EXTRA_ALLOWED_ORIGINS')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      authPostApproved: bool('AUTH_POST_APPROVED', false),
      authExceptions: parseAuthExceptions(str('AUTH_POST_EXCEPTIONS')),
      readPostApproved: bool('READ_POST_APPROVED', false),
      readPostExceptions: parseAuthExceptions(str('READ_POST_EXCEPTIONS')),
      stagingWriteApproved: bool('STAGING_WRITE_APPROVED', false),
    },
    headless: bool('HEADLESS', true),
  };
}

export function getRoleCredentials(role: RoleKey): { username: string; password: string } | undefined {
  loadEnvFiles();
  const prefix = ROLE_ENV_PREFIX[role];
  const username = str(`${prefix}_USERNAME`);
  const password = str(`${prefix}_PASSWORD`);
  if (!username || !password) return undefined;
  return { username, password };
}

export function getDbConfig(): DbConfig | undefined {
  loadEnvFiles();
  const host = str('DB_HOST');
  const user = str('DB_USER');
  const password = str('DB_PASSWORD');
  const database = str('DB_NAME');
  if (!host || !user || !password || !database) return undefined;
  return {
    host,
    port: Number(str('DB_PORT', '5432')),
    database,
    user,
    password,
    ssl: bool('DB_SSL', false),
    statementTimeoutMs: Number(str('DB_STATEMENT_TIMEOUT_MS', '30000')),
    requireSelectOnly: bool('DB_REQUIRE_SELECT_ONLY', true),
  };
}

/** Non-secret summary of the environment, safe for reports. */
export function describeEnvironment(): Record<string, string> {
  const cfg = getConfig();
  const roles = (Object.keys(ROLE_ENV_PREFIX) as RoleKey[])
    .map((r) => `${r}:${getRoleCredentials(r) ? 'configured' : 'missing'}`)
    .join(', ');
  return {
    PHBID_ENV: cfg.envName,
    FRONTEND_BASE_URL: cfg.frontendBaseUrl,
    API_BASE_URL: cfg.apiBaseUrl,
    LEGACY_LAUT_URL: cfg.legacyLautUrl,
    LEGACY_DARAT_URL: cfg.legacyDaratUrl,
    GUARD_UNVERIFIED_GET: cfg.guard.unverifiedGet,
    AUTH_POST_APPROVED: String(cfg.guard.authPostApproved),
    READ_POST_APPROVED: String(cfg.guard.readPostApproved),
    STAGING_WRITE_APPROVED: String(cfg.guard.stagingWriteApproved),
    READ_POST_EXCEPTIONS: cfg.guard.readPostExceptions.map((e) => `${e.method} ${new URL(e.url).host}${new URL(e.url).pathname}`).join(', ') || '(none)',
    AUTH_POST_EXCEPTIONS: cfg.guard.authExceptions.map((e) => `${e.method} ${new URL(e.url).pathname}`).join(', ') || '(none)',
    ROLE_CREDENTIALS: roles,
    DATABASE: getDbConfig() ? 'configured (values hidden)' : 'not configured',
    NODE_VERSION: process.version,
  };
}
