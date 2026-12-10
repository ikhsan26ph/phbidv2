/**
 * Secret redaction for anything written to reports, logs, or attachments.
 *
 * Layers:
 *  1. Exact-value redaction of secret-looking environment variables.
 *  2. Pattern redaction (JWT, Bearer, basic auth, connection strings, cookies, key=value secrets).
 *  3. Key-name redaction for objects (password, token, cookie, authorization, ...).
 */

export const REDACTED = '[REDACTED]';

/**
 * Env vars whose VALUES are redacted wherever they appear.
 *  - project credentials: PHBID_*_USERNAME/PASSWORD, DB_USER, DB_PASSWORD
 *  - generic secret names: *PASSWORD*, *SECRET*, *TOKEN*, *API_KEY*, *PRIVATE_KEY*
 * Intentionally NOT matching broad names like *SESSION* (e.g. XDG_SESSION_CLASS=user
 * would otherwise redact the word "user" everywhere).
 */
const SECRET_ENV_NAME = /(PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY|PRIVATE_?KEY|^PHBID_.*_USERNAME$|^DB_USER$)/i;
const MIN_SECRET_LEN = 6;

const SENSITIVE_KEY =
  /^(password|passwd|pwd|pass|secret|token|access_?token|refresh_?token|id_?token|api_?key|authorization|cookie|set-cookie|session|sessionid|connection_?string|private_?key|otp|pin)$/i;

const PATTERNS: Array<[RegExp, string]> = [
  // postgres://user:pass@host  -> postgres://[REDACTED]@host
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi, `$1${REDACTED}@`],
  // Authorization: Bearer xxx / Basic xxx
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/g, `$1 ${REDACTED}`],
  // JWT-like
  [/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g, REDACTED],
  // key=value / key: value / "key":"value" for sensitive keys
  [
    /(["']?\b(?:password|passwd|pwd|secret|token|access_token|refresh_token|api_?key|apikey|session(?:id)?|cookie|authorization)\b["']?\s*[:=]\s*)(["']?)[^"'\s,;&}]+\2/gi,
    `$1$2${REDACTED}$2`,
  ],
  // Cookie / Set-Cookie header values
  [/\b((?:set-)?cookie:\s*)[^\r\n]+/gi, `$1${REDACTED}`],
];

function secretEnvValues(env: NodeJS.ProcessEnv = process.env): string[] {
  return Object.entries(env)
    .filter(([k, v]) => SECRET_ENV_NAME.test(k) && typeof v === 'string' && v.length >= MIN_SECRET_LEN)
    .map(([, v]) => v as string)
    .sort((a, b) => b.length - a.length);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function redactString(input: string, extraSecrets: string[] = []): string {
  let out = input;
  for (const secret of [...extraSecrets, ...secretEnvValues()]) {
    if (secret && secret.length >= MIN_SECRET_LEN) out = out.replace(new RegExp(escapeRegExp(secret), 'g'), REDACTED);
  }
  for (const [re, repl] of PATTERNS) out = out.replace(re, repl);
  return out;
}

export function redact<T>(value: T, extraSecrets: string[] = [], depth = 0): T {
  if (depth > 20) return REDACTED as unknown as T;
  if (typeof value === 'string') return redactString(value, extraSecrets) as unknown as T;
  if (Array.isArray(value)) return value.map((v) => redact(v, extraSecrets, depth + 1)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEY.test(k) ? REDACTED : redact(v, extraSecrets, depth + 1);
    }
    return out as T;
  }
  return value;
}

/** Strip query string values from a URL (keep keys) – query params often carry tokens/PII. */
export function redactUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.username || u.password) {
      u.username = '';
      u.password = '';
    }
    for (const key of [...u.searchParams.keys()]) u.searchParams.set(key, '…');
    return redactString(u.toString());
  } catch {
    return redactString(url);
  }
}
