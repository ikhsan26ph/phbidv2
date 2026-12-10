import type { BrowserContext, Route, WebSocketRoute } from '@playwright/test';
import { decide, decideWebSocket, type GuardCategory, type GuardPolicyOptions } from './readonly-policy';
import { redactUrl } from './redact';

export interface GuardEvent {
  at: string;
  action: 'allow' | 'block';
  category: GuardCategory;
  method: string;
  url: string; // redacted
  resourceType?: string;
  reason: string;
  transport: 'http' | 'websocket';
}

/**
 * Installs a deny-by-default request interceptor on a BrowserContext.
 *
 * NOTE (limitations, documented on purpose):
 *  - context.request / page.request (APIRequestContext) bypass routing. They are banned
 *    in test code by tests/unit/static-safety-scan.spec.ts; use ReadOnlyApiClient instead.
 *  - Service workers must be blocked (playwright.config.ts: serviceWorkers: 'block'),
 *    otherwise requests made by a service worker are not routed.
 */
export class BrowserReadOnlyGuard {
  readonly events: GuardEvent[] = [];

  constructor(private readonly opts: GuardPolicyOptions) {}

  async install(context: BrowserContext): Promise<void> {
    await context.route('**/*', (route) => this.handle(route));
    await context.routeWebSocket(/.*/, (ws) => this.handleWebSocket(ws));
  }

  private record(e: Omit<GuardEvent, 'at'>): void {
    this.events.push({ at: new Date().toISOString(), ...e });
  }

  private async handle(route: Route): Promise<void> {
    const req = route.request();
    let decision;
    try {
      decision = decide({ method: req.method(), url: req.url(), resourceType: req.resourceType() }, this.opts);
    } catch (err) {
      decision = { action: 'block' as const, category: 'invalid-url' as const, reason: `guard error: ${String(err)}` };
    }
    // Only log interesting traffic in full; plain frontend assets are aggregated to keep logs small.
    if (decision.category !== 'frontend-page-or-asset' && decision.category !== 'local-scheme') {
      this.record({
        action: decision.action,
        category: decision.category,
        method: req.method(),
        url: redactUrl(req.url()),
        resourceType: req.resourceType(),
        reason: decision.reason,
        transport: 'http',
      });
    } else {
      this.assetCount++;
    }
    if (decision.action === 'allow') {
      await route.continue();
    } else {
      await route.abort('blockedbyclient');
    }
  }

  private assetCount = 0;

  private handleWebSocket(ws: WebSocketRoute): void {
    const decision = decideWebSocket(ws.url(), this.opts.frontendBaseUrl);
    this.record({
      action: decision.action,
      category: decision.category,
      method: 'WEBSOCKET',
      url: redactUrl(ws.url()),
      reason: decision.reason,
      transport: 'websocket',
    });
    if (decision.action === 'allow') {
      ws.connectToServer();
    } else {
      // Not connecting to the server == nothing leaves the browser.
      void ws.close({ code: 1008, reason: 'blocked by PHBID read-only guard' });
    }
  }

  blocked(): GuardEvent[] {
    return this.events.filter((e) => e.action === 'block');
  }

  blockedMutations(): GuardEvent[] {
    return this.events.filter((e) => e.action === 'block' && e.category === 'non-read-only-method');
  }

  summary(): Record<string, number> {
    const s: Record<string, number> = { 'frontend-page-or-asset (allowed)': this.assetCount };
    for (const e of this.events) {
      const k = `${e.category} (${e.action})`;
      s[k] = (s[k] ?? 0) + 1;
    }
    return s;
  }
}
