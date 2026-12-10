/**
 * Allowlist of API endpoints that have been VERIFIED as safe (no side effects).
 *
 * Rules:
 *  - Only GET/HEAD may ever be listed.
 *  - An endpoint is only usable when sideEffectReview.reviewed === true and the
 *    review records evidence (what was checked, by whom, when).
 *  - "It is a GET" is NOT sufficient evidence. Some GETs mark notifications as read,
 *    generate PDFs, log out, write audit rows, etc.
 *  - Paths are templates relative to API_BASE_URL, e.g. "/orders/:id".
 *
 * STATUS (2026-11-16): EMPTY. No backend endpoint has been observed with an
 * authenticated session yet, so nothing is verified. See docs/discovery-report.md.
 */

export type ReadMethod = 'GET' | 'HEAD';

export interface SideEffectReview {
  reviewed: boolean;
  /** What evidence shows the endpoint has no side effects (code review, DB diff, dev confirmation). */
  evidence: string;
  reviewedBy: string;
  reviewedAt: string; // ISO date
}

export interface VerifiedEndpoint {
  id: string;
  method: ReadMethod;
  path: string;
  /** Query parameter names that may be sent. Anything else is rejected. */
  allowedQueryParams?: string[];
  sideEffectReview: SideEffectReview;
  notes?: string;
}

export const VERIFIED_ENDPOINTS: VerifiedEndpoint[] = [
  // Intentionally empty until endpoints are observed and reviewed.
  // Example shape (NOT a real, verified endpoint):
  // {
  //   id: 'orders.list',
  //   method: 'GET',
  //   path: '/orders',
  //   allowedQueryParams: ['page', 'limit', 'search'],
  //   sideEffectReview: { reviewed: true, evidence: 'backend code review PR#..', reviewedBy: '...', reviewedAt: '2026-..' },
  // },
];

function templateToRegExp(template: string): RegExp {
  const escaped = template
    .replace(/\/+$/, '')
    .split('/')
    .map((seg) => (seg.startsWith(':') ? '[^/]+' : seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    .join('/');
  return new RegExp(`^${escaped}/?$`);
}

export function isActive(e: VerifiedEndpoint): boolean {
  return (
    (e.method === 'GET' || e.method === 'HEAD') &&
    e.sideEffectReview.reviewed === true &&
    e.sideEffectReview.evidence.trim().length > 0 &&
    e.sideEffectReview.reviewedBy.trim().length > 0
  );
}

/** Path of `url` relative to the API base, or undefined if `url` is not under the base. */
export function relativeApiPath(url: string, apiBaseUrl: string): string | undefined {
  const u = new URL(url);
  const b = new URL(apiBaseUrl);
  if (u.origin !== b.origin) return undefined;
  const basePath = b.pathname.replace(/\/+$/, '');
  if (basePath && !(u.pathname === basePath || u.pathname.startsWith(basePath + '/'))) return undefined;
  return u.pathname.slice(basePath.length) || '/';
}

export function matchVerifiedEndpoint(
  method: string,
  url: string,
  apiBaseUrl: string,
  endpoints: VerifiedEndpoint[] = VERIFIED_ENDPOINTS,
): VerifiedEndpoint | undefined {
  const m = method.toUpperCase();
  let rel: string | undefined;
  try {
    rel = relativeApiPath(url, apiBaseUrl);
  } catch {
    return undefined;
  }
  if (rel === undefined) return undefined;
  const query = new URL(url).searchParams;
  return endpoints.find((e) => {
    if (!isActive(e)) return false;
    if (e.method !== m && !(m === 'HEAD' && e.method === 'GET')) return false;
    if (!templateToRegExp(e.path).test(rel!)) return false;
    const allowed = new Set(e.allowedQueryParams ?? []);
    for (const key of query.keys()) if (!allowed.has(key)) return false;
    return true;
  });
}
