import { request as pwRequest, type APIRequestContext } from '@playwright/test';
import { isActive, VERIFIED_ENDPOINTS, type VerifiedEndpoint } from './endpoint-allowlist';
import { redact, redactUrl } from '../safety/redact';

export class ReadOnlyViolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReadOnlyViolationError';
  }
}

export interface ApiCallLog {
  at: string;
  endpointId: string;
  method: 'GET' | 'HEAD';
  url: string; // redacted
  status?: number;
  error?: string;
}

export interface ApiResponse {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

/**
 * Read-only API client.
 *
 * - Exposes ONLY get() and head(). There is no generic fetch / post / put / patch / delete.
 * - Calls are addressed by endpoint id from the verified allowlist, never by raw URL.
 * - Path params are URL-encoded and may not contain "/" or "..".
 * - Query parameters must be declared in the endpoint's allowedQueryParams.
 * - Redirects are not followed (a redirect could land on a side-effecting route).
 * - Authentication is injected by the caller via extraHTTPHeaders; the auth scheme of
 *   the V2 backend is NOT yet known (see docs/discovery-report.md).
 */
export class ReadOnlyApiClient {
  readonly calls: ApiCallLog[] = [];
  private readonly byId: Map<string, VerifiedEndpoint>;

  private constructor(
    private readonly ctx: APIRequestContext,
    private readonly baseUrl: string,
    endpoints: VerifiedEndpoint[],
  ) {
    ReadOnlyApiClient.assertReadOnlyAllowlist(endpoints);
    this.byId = new Map(endpoints.filter(isActive).map((e) => [e.id, e]));
  }

  static assertReadOnlyAllowlist(endpoints: VerifiedEndpoint[]): void {
    for (const e of endpoints) {
      if (e.method !== 'GET' && e.method !== 'HEAD') {
        throw new ReadOnlyViolationError(`allowlist entry ${e.id} uses ${String(e.method)}; only GET/HEAD allowed`);
      }
    }
  }

  static async create(opts: {
    baseUrl: string;
    extraHTTPHeaders?: Record<string, string>;
    endpoints?: VerifiedEndpoint[];
    timeoutMs?: number;
  }): Promise<ReadOnlyApiClient> {
    ReadOnlyApiClient.assertReadOnlyAllowlist(opts.endpoints ?? VERIFIED_ENDPOINTS);
    const ctx = await pwRequest.newContext({
      extraHTTPHeaders: opts.extraHTTPHeaders,
      timeout: opts.timeoutMs ?? 15000,
      ignoreHTTPSErrors: false,
    });
    return new ReadOnlyApiClient(ctx, opts.baseUrl.replace(/\/+$/, ''), opts.endpoints ?? VERIFIED_ENDPOINTS);
  }

  buildUrl(endpoint: VerifiedEndpoint, params: Record<string, string | number> = {}, query: Record<string, string | number> = {}): string {
    const path = endpoint.path
      .split('/')
      .map((seg) => {
        if (!seg.startsWith(':')) return seg;
        const name = seg.slice(1);
        const raw = params[name];
        if (raw === undefined) throw new ReadOnlyViolationError(`missing path param :${name} for ${endpoint.id}`);
        const s = String(raw);
        if (s.includes('/') || s.includes('..') || s.includes('\\')) {
          throw new ReadOnlyViolationError(`illegal characters in path param :${name}`);
        }
        return encodeURIComponent(s);
      })
      .join('/');
    const allowed = new Set(endpoint.allowedQueryParams ?? []);
    const url = new URL(this.baseUrl + path);
    for (const [k, v] of Object.entries(query)) {
      if (!allowed.has(k)) throw new ReadOnlyViolationError(`query param "${k}" not allowed for ${endpoint.id}`);
      url.searchParams.set(k, String(v));
    }
    if (!url.toString().startsWith(this.baseUrl)) {
      throw new ReadOnlyViolationError('resolved URL escapes the API base URL');
    }
    return url.toString();
  }

  private resolve(endpointId: string, method: 'GET' | 'HEAD'): VerifiedEndpoint {
    const e = this.byId.get(endpointId);
    if (!e) {
      throw new ReadOnlyViolationError(
        `endpoint "${endpointId}" is not in the verified allowlist (or its side-effect review is incomplete)`,
      );
    }
    if (method === 'GET' && e.method !== 'GET') throw new ReadOnlyViolationError(`${endpointId} only allows ${e.method}`);
    return e;
  }

  async get(endpointId: string, params?: Record<string, string | number>, query?: Record<string, string | number>): Promise<ApiResponse> {
    return this.send('GET', endpointId, params, query);
  }

  async head(endpointId: string, params?: Record<string, string | number>, query?: Record<string, string | number>): Promise<ApiResponse> {
    return this.send('HEAD', endpointId, params, query);
  }

  private async send(
    method: 'GET' | 'HEAD',
    endpointId: string,
    params?: Record<string, string | number>,
    query?: Record<string, string | number>,
  ): Promise<ApiResponse> {
    const e = this.resolve(endpointId, method);
    const url = this.buildUrl(e, params, query);
    const log: ApiCallLog = { at: new Date().toISOString(), endpointId, method, url: redactUrl(url) };
    this.calls.push(log);
    try {
      const res = method === 'GET' ? await this.ctx.get(url, { maxRedirects: 0 }) : await this.ctx.head(url, { maxRedirects: 0 });
      log.status = res.status();
      let body: unknown = undefined;
      if (method === 'GET') {
        const text = await res.text();
        try {
          body = JSON.parse(text);
        } catch {
          body = text;
        }
      }
      return { status: res.status(), headers: redact(res.headers()), body };
    } catch (err) {
      log.error = String(err);
      throw err;
    }
  }

  async dispose(): Promise<void> {
    await this.ctx.dispose();
  }
}
