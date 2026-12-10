import type { Browser, BrowserContext } from '@playwright/test';
import { BrowserReadOnlyGuard } from '../safety/browser-guard';
import { getConfig } from '../config/env';

export type LegacySystem = 'laut' | 'darat';

export function legacyBaseUrl(sys: LegacySystem): string {
  const cfg = getConfig();
  return sys === 'laut' ? cfg.legacyLautUrl : cfg.legacyDaratUrl;
}

/**
 * Browser context for a LEGACY system (Laut/Darat demo). Same deny-by-default guard as V2, but the
 * "frontend" origin is the legacy site: GET pages/assets of that origin are allowed, every non-GET is
 * blocked except the exact URLs in AUTH_POST_EXCEPTIONS (legacy login), risky-named GETs
 * (logout/keluar/hapus/batal/...) are blocked, and other origins are blocked unless listed in
 * GUARD_EXTRA_ALLOWED_ORIGINS. Legacy has no verified API allowlist: its API-like GETs are blocked.
 */
export async function newLegacyContext(
  browser: Browser,
  sys: LegacySystem,
  opts: { storageState?: string } = {},
): Promise<{ context: BrowserContext; guard: BrowserReadOnlyGuard; baseUrl: string }> {
  const cfg = getConfig();
  const baseUrl = legacyBaseUrl(sys);
  const origin = new URL(baseUrl).origin;
  const guard = new BrowserReadOnlyGuard({
    frontendBaseUrl: origin,
    apiBaseUrl: `${origin}/api`,
    extraAllowedOrigins: cfg.guard.extraAllowedOrigins,
    unverifiedGet: 'block',
    isVerifiedApiGet: () => false,
    authExceptions: [
      ...(cfg.guard.authPostApproved ? cfg.guard.authExceptions : []),
      // user-approved 2026-11-17 (option A): exact legacy list-query POSTs only
      ...(cfg.guard.readPostApproved ? cfg.guard.readPostExceptions : []),
    ],
  });
  const context = await browser.newContext({ serviceWorkers: 'block', storageState: opts.storageState, locale: 'id-ID', timezoneId: 'Asia/Jakarta' });
  await guard.install(context);
  return { context, guard, baseUrl };
}
