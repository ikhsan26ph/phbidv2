/**
 * Pure decision function for the browser read-only guard.
 * Deny-by-default: anything not explicitly recognised as read-only is blocked.
 */

export type GuardAction = 'allow' | 'block';

export type GuardCategory =
  | 'local-scheme'
  | 'cors-preflight'
  | 'frontend-page-or-asset'
  | 'verified-api-get'
  | 'unverified-api-get-logged'
  | 'extra-allowed-origin'
  | 'approved-auth-exception'
  | 'approved-staging-write'
  | 'approved-template-download'
  // block categories
  | 'non-read-only-method'
  | 'unverified-api-get'
  | 'risky-get-path'
  | 'third-party-origin'
  | 'unsupported-scheme'
  | 'invalid-url';

export interface GuardDecision {
  action: GuardAction;
  category: GuardCategory;
  reason: string;
}

export interface GuardRequest {
  method: string;
  url: string;
  resourceType?: string;
}

export interface GuardPolicyOptions {
  frontendBaseUrl: string;
  apiBaseUrl: string;
  extraAllowedOrigins?: string[];
  unverifiedGet: 'block' | 'log';
  /** Returns true only for endpoints in the verified allowlist. */
  isVerifiedApiGet: (method: string, url: string) => boolean;
  /** Non-empty ONLY when AUTH_POST_APPROVED=true and exact auth requests are configured. */
  authExceptions?: Array<{ method: string; url: string }>;
  /**
   * Allow non-GET requests to the API origin. Set ONLY for sessions opened by mutation scenarios when
   * STAGING_WRITE_APPROVED=true and the API host is a staging host (user approval 2026-11-25: writes allowed on staging only).
   */
  allowApiWrites?: boolean;
}

const READ_METHODS = new Set(['GET', 'HEAD']);

/**
 * GET paths whose names suggest side effects. Blocked even when the method is GET,
 * because "GET" does not prove "no side effect".
 */
/**
 * Master import template download (GET {api}/master-import/<master>/template). Its path contains "import", so the risky-path
 * rule would block it. Allowed ONLY in staging write sessions (allowApiWrites: STAGING_WRITE_APPROVED + staging host), on the
 * API origin, for this exact path shape. User approval 2026-12-02 ("lakukan semuanya! saya beri izin!") for the PHB002/003 import test.
 */
export const TEMPLATE_DOWNLOAD_PATH = /\/master-import\/[a-z0-9-]+\/template$/i;

export const RISKY_GET_PATH =
  /(^|[/_.-])(logout|log-out|signout|sign-out|delete|remove|destroy|reset|approve|reject|cancel|confirm|activate|deactivate|mark-?(as-?)?read|read-?all|resend|send|trigger|generate|regenerate|sync|import|publish|submit|unsubscribe|seed|migrate|truncate|purge|toggle|execute|impersonate|hapus|batal|setuju|setujui|tolak|kirim|aktifkan|nonaktifkan|simpan|keluar)([/_.-]|$)/i;

/** Static files cannot have side effects; their names (e.g. toggle-switch.js) must not trigger the risky-path rule. */
const STATIC_ASSET = /\.(?:js|mjs|css|map|png|jpe?g|gif|svg|ico|webp|woff2?|ttf|eot|otf)$/i;

function stripQuery(url: string): string {
  const u = new URL(url);
  return `${u.origin}${u.pathname}`;
}

/** Writes are only ever allowed against a host whose name says it is staging. */
export function isStagingHost(url: string): boolean {
  try {
    return /(^|[.-])staging([.-]|$)/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

function originOf(url: string): string {
  return new URL(url).origin;
}

export function decide(req: GuardRequest, opts: GuardPolicyOptions): GuardDecision {
  let u: URL;
  try {
    u = new URL(req.url);
  } catch {
    return { action: 'block', category: 'invalid-url', reason: 'URL could not be parsed' };
  }

  if (['data:', 'blob:', 'about:'].includes(u.protocol)) {
    return { action: 'allow', category: 'local-scheme', reason: `${u.protocol} resource` };
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    return { action: 'block', category: 'unsupported-scheme', reason: `scheme ${u.protocol} not allowed` };
  }

  const method = req.method.toUpperCase();

  if (method === 'OPTIONS') {
    // CORS preflight carries no body and is followed by the real request, which is evaluated separately.
    return { action: 'allow', category: 'cors-preflight', reason: 'preflight; actual request is guarded' };
  }

  if (!READ_METHODS.has(method)) {
    const ex = (opts.authExceptions ?? []).find(
      (e) => e.method.toUpperCase() === method && stripQuery(e.url) === stripQuery(req.url),
    );
    if (ex) {
      return {
        action: 'allow',
        category: 'approved-auth-exception',
        reason: 'explicitly approved auth request (AUTH_POST_APPROVED=true + AUTH_POST_EXCEPTIONS)',
      };
    }
    if (opts.allowApiWrites && u.origin === originOf(opts.apiBaseUrl) && isStagingHost(opts.apiBaseUrl)) {
      return { action: 'allow', category: 'approved-staging-write', reason: 'write to staging API approved for mutation scenario (STAGING_WRITE_APPROVED)' };
    }
    return { action: 'block', category: 'non-read-only-method', reason: `${method} is not read-only` };
  }

  if (
    opts.allowApiWrites &&
    TEMPLATE_DOWNLOAD_PATH.test(u.pathname) &&
    u.origin === originOf(opts.apiBaseUrl) &&
    isStagingHost(opts.apiBaseUrl)
  ) {
    return { action: 'allow', category: 'approved-template-download', reason: 'master import template download in a staging write session (user approval 2026-12-02)' };
  }

  if (!STATIC_ASSET.test(u.pathname) && RISKY_GET_PATH.test(u.pathname)) {
    return { action: 'block', category: 'risky-get-path', reason: 'path name suggests a side effect' };
  }

  const frontendOrigin = originOf(opts.frontendBaseUrl);
  const apiOrigin = originOf(opts.apiBaseUrl);
  const apiPath = new URL(opts.apiBaseUrl).pathname.replace(/\/+$/, '');

  const isApiRequest =
    (u.origin === apiOrigin && (!apiPath || u.pathname === apiPath || u.pathname.startsWith(apiPath + '/'))) ||
    (u.origin === apiOrigin && apiOrigin !== frontendOrigin) ||
    // Next.js route handlers / rewrites on the frontend origin
    (u.origin === frontendOrigin && /^\/api(\/|$)/.test(u.pathname));

  if (isApiRequest) {
    if (opts.isVerifiedApiGet(method, req.url)) {
      return { action: 'allow', category: 'verified-api-get', reason: 'endpoint in verified allowlist' };
    }
    if (opts.unverifiedGet === 'log') {
      return {
        action: 'allow',
        category: 'unverified-api-get-logged',
        reason: 'unverified API GET allowed for discovery (GUARD_UNVERIFIED_GET=log)',
      };
    }
    return { action: 'block', category: 'unverified-api-get', reason: 'API GET not in verified allowlist' };
  }

  if (u.origin === frontendOrigin) {
    return { action: 'allow', category: 'frontend-page-or-asset', reason: 'frontend page/asset GET' };
  }

  if ((opts.extraAllowedOrigins ?? []).some((o) => originOf(o) === u.origin)) {
    return { action: 'allow', category: 'extra-allowed-origin', reason: 'origin in GUARD_EXTRA_ALLOWED_ORIGINS' };
  }

  return { action: 'block', category: 'third-party-origin', reason: `origin ${u.origin} not allowed` };
}

/** WebSocket policy: only the Next.js dev HMR socket on the frontend origin is allowed. */
export function decideWebSocket(url: string, frontendBaseUrl: string): GuardDecision {
  try {
    const u = new URL(url);
    const f = new URL(frontendBaseUrl);
    const sameHost = u.host === f.host;
    if (sameHost && u.pathname.startsWith('/_next/webpack-hmr')) {
      return { action: 'allow', category: 'frontend-page-or-asset', reason: 'Next.js dev HMR socket' };
    }
    return { action: 'block', category: 'non-read-only-method', reason: 'WebSocket can carry mutations; blocked' };
  } catch {
    return { action: 'block', category: 'invalid-url', reason: 'URL could not be parsed' };
  }
}
